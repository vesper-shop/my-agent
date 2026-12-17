import type {
	Channel,
	ChannelName,
	InboundMessage,
	InboundText,
	Reaction,
} from "@my-agent/channels";
import type { Event } from "@my-agent/events";
import { MINUTE, type Sql } from "@my-agent/core";
import * as v from "valibot";
import { said, type Role } from "./render";

export { said } from "./render";

export interface Logged {
	id: string;
	role: Role;
	text: string;
	at: number;
}

export interface ConversationOptions {
	sql: Sql;
	channel: (name: ChannelName) => Channel;
	log: (message: Logged) => boolean;
	clock: () => number;
	wait: ((ms: number) => Promise<void>) | null;
}

export interface Utterance {
	text: string;
	typingMs: number;
	thinkingMs: number;
	to: number | null;
}

export interface Place {
	direct: boolean;
	comment: boolean;
}

export interface Conversation {
	receive(message: InboundMessage, seen: string | null, linked: string[]): Event | null;
	home(): string | null;
	current(): string | null;
	begin(chat: string): void;
	mark(post: InboundText): void;
	say(utterance: Utterance): Promise<void>;
	direct(): boolean | null;
	where(to: number | null): Place | null;
	sticker(url: string, to: number | null): Promise<void>;
	photo(image: Blob, text: string, to: number | null): Promise<void>;
	unsend(): Promise<string>;
	react(reaction: Reaction, to: number): Promise<void>;
	reactTo(chat: string, messageId: string, reaction: Reaction): Promise<void>;
}

const TYPING_MS = 4500;
const UNSEND_MS = 2 * MINUTE;
const KEEP_MS = 7 * 24 * 60 * MINUTE;

const CHAT = `CREATE TABLE IF NOT EXISTS chat (
	ref INTEGER PRIMARY KEY,
	chat TEXT NOT NULL,
	message_id TEXT NOT NULL,
	thread TEXT,
	role TEXT NOT NULL CHECK (role IN ('user', 'assistant')),
	text TEXT NOT NULL,
	at INTEGER NOT NULL,
	UNIQUE (chat, message_id)
)`;
const SCHEMA = [
	CHAT,
	`CREATE TABLE IF NOT EXISTS chats (
		key TEXT PRIMARY KEY,
		channel TEXT NOT NULL CHECK (channel IN ('telegram', 'feishu')),
		chat_id TEXT NOT NULL,
		direct INTEGER NOT NULL CHECK (direct IN (0, 1)),
		at INTEGER NOT NULL
	)`,
	"CREATE TABLE IF NOT EXISTS turn (id INTEGER PRIMARY KEY CHECK (id = 1), key TEXT NOT NULL)",
	`CREATE TABLE IF NOT EXISTS posts (
		channel TEXT NOT NULL,
		message_id TEXT NOT NULL,
		at INTEGER NOT NULL,
		PRIMARY KEY (channel, message_id)
	)`,
];
const CHAT_BY_CHAT = [
	"ALTER TABLE chat RENAME TO chat_old",
	CHAT,
	"INSERT INTO chat (ref, chat, message_id, role, text, at) SELECT ref, channel || ':?', message_id, role, text, at FROM chat_old",
	"DROP TABLE chat_old",
];
const FROM_LAST_MESSAGE = [
	"INSERT OR IGNORE INTO chats (key, channel, chat_id, direct, at) SELECT channel || ':' || chat_id, channel, chat_id, reply_to IS NULL, 0 FROM last_message",
	"INSERT OR IGNORE INTO turn (id, key) SELECT 1, channel || ':' || chat_id FROM last_message",
	"DROP TABLE last_message",
];

const Ref = v.tuple([v.object({ ref: v.number() })]);
const QuotedRows = v.array(v.object({ role: v.picklist(["user", "assistant"]), text: v.string() }));
const Answered = v.array(
	v.object({
		chat: v.string(),
		message_id: v.string(),
		thread: v.nullable(v.string()),
		direct: v.picklist([0, 1]),
		comment: v.picklist([0, 1]),
		buried: v.picklist([0, 1]),
	}),
);
const Keys = v.array(v.object({ key: v.string() }));
const Direct = v.array(v.object({ direct: v.picklist([0, 1]) }));
const Owner = v.array(v.object({ chat: v.string() }));
const Sent = v.array(
	v.object({
		ref: v.number(),
		chat: v.string(),
		message_id: v.string(),
		text: v.string(),
		at: v.number(),
	}),
);
const Row = v.tuple([
	v.object({
		key: v.string(),
		channel: v.picklist(["telegram", "feishu"]),
		chat_id: v.string(),
		direct: v.picklist([0, 1]),
	}),
]);

const key = (name: ChannelName, chatId: string) => `${name}:${chatId}`;

export function createConversation(options: ConversationOptions): Conversation {
	const { sql, channel, clock, wait } = options;
	const has = (table: string, column: string) =>
		sql.exec(`SELECT 1 FROM pragma_table_info('${table}') WHERE name = ?`, column).toArray()
			.length > 0;
	const run = (statements: string[]) => {
		for (const statement of statements) sql.exec(statement);
	};
	if (has("chat", "channel")) run(CHAT_BY_CHAT);
	run(SCHEMA);
	if (has("last_message", "comment")) run(FROM_LAST_MESSAGE);
	if (!has("chat", "thread")) sql.exec("ALTER TABLE chat ADD COLUMN thread TEXT");
	for (const column of ["message_id", "reply_to", "comment"])
		if (has("chats", column)) sql.exec(`ALTER TABLE chats DROP COLUMN ${column}`);

	const row = (chat: string) => {
		const rows = sql
			.exec("SELECT key, channel, chat_id, direct FROM chats WHERE key = ?", chat)
			.toArray();
		if (!rows.length) throw new Error(`${chat} is not a chat`);
		return v.parse(Row, rows)[0];
	};
	const current = () => {
		const [turn] = v.parse(Keys, sql.exec("SELECT key FROM turn").toArray());
		return turn ? turn.key : null;
	};
	const home = () => {
		const [found] = v.parse(
			Keys,
			sql.exec("SELECT key FROM chats WHERE direct = 1 ORDER BY at DESC LIMIT 1").toArray(),
		);
		return found ? found.key : null;
	};
	const answered = (to: number) => {
		const [found] = v.parse(
			Answered,
			sql
				.exec(
					"SELECT m.chat, m.message_id, m.thread, c.direct, EXISTS (SELECT 1 FROM posts WHERE channel = c.channel AND message_id = m.thread) AS comment, (SELECT role = 'user' AND ref > m.ref FROM chat WHERE chat = m.chat ORDER BY ref DESC LIMIT 1) AS buried FROM chat AS m JOIN chats AS c ON c.key = m.chat WHERE m.ref = ?",
					to,
				)
				.toArray(),
		);
		return found ? found : null;
	};
	const aim = (to: number | null) => {
		const found = to === null ? null : answered(to);
		const chat = to === null ? home() : found === null ? null : found.chat;
		if (chat === null)
			throw new Error(to === null ? "No direct chat to speak in" : `No message #${to}`);
		const at = row(chat);
		const quote =
			found === null || (found.direct === 1 && found.buried === 0) ? null : found.message_id;
		const thread = found === null ? null : found.thread;
		return { at, quote, address: { chatId: at.chat_id, thread } };
	};

	const reacted = (message: InboundMessage & { kind: "reaction" }) => {
		if (message.chatId !== null) return key(message.channel, message.chatId);
		const [found] = v.parse(
			Owner,
			sql
				.exec(
					"SELECT chat FROM chat WHERE chat LIKE ? AND message_id = ? ORDER BY ref DESC LIMIT 1",
					`${message.channel}:%`,
					message.messageId,
				)
				.toArray(),
		);
		return found ? found.chat : null;
	};

	const record = (
		chat: string,
		messageId: string,
		thread: string | null,
		role: Role,
		text: string,
		at: number,
	) => {
		sql.exec("DELETE FROM chat WHERE at < ?", at - KEEP_MS);
		const [{ ref }] = v.parse(
			Ref,
			sql
				.exec(
					"INSERT INTO chat (chat, message_id, thread, role, text, at) VALUES (?, ?, ?, ?, ?, ?) ON CONFLICT (chat, message_id) DO UPDATE SET text = excluded.text RETURNING ref",
					chat,
					messageId,
					thread,
					role,
					text,
					at,
				)
				.toArray(),
		);
		return ref;
	};

	function mark(post: InboundText) {
		sql.exec("DELETE FROM posts WHERE at < ?", post.sentAt - KEEP_MS);
		sql.exec(
			"INSERT OR IGNORE INTO posts (channel, message_id, at) VALUES (?, ?, ?)",
			post.channel,
			post.messageId,
			post.sentAt,
		);
	}

	return {
		mark,
		receive(message, seen, linked) {
			const id = `${message.channel}:${message.eventId}`;
			const chat =
				message.kind === "reaction"
					? reacted(message)
					: key(message.channel, message.address.chatId);
			const [quoted] =
				message.kind === "reaction" || message.quoted === null
					? []
					: v.parse(
							QuotedRows,
							sql
								.exec(
									"SELECT role, text FROM chat WHERE chat = ? AND message_id = ?",
									chat,
									message.quoted,
								)
								.toArray(),
						);
			if (message.kind === "post") mark(message);
			const comment =
				message.kind !== "reaction" &&
				sql
					.exec(
						"SELECT 1 FROM posts WHERE channel = ? AND message_id = ?",
						message.channel,
						message.address.thread,
					)
					.toArray().length > 0;
			const text = said(message, { quoted: quoted ? quoted : null, seen, linked, comment });
			if (!options.log({ id, role: "user", text, at: message.sentAt })) return null;
			if (message.kind === "reaction")
				return { id, chat, text, at: message.sentAt, ref: null, user: true, quiet: false };
			const at = key(message.channel, message.address.chatId);
			const ref = record(
				at,
				message.messageId,
				message.address.thread,
				"user",
				text,
				message.sentAt,
			);
			sql.exec(
				"INSERT OR REPLACE INTO chats (key, channel, chat_id, direct, at) VALUES (?, ?, ?, ?, ?)",
				at,
				message.channel,
				message.address.chatId,
				message.direct ? 1 : 0,
				message.sentAt,
			);
			return { id, chat, text, at: message.sentAt, ref, user: true, quiet: false };
		},
		home,
		current,
		begin(chat) {
			sql.exec("INSERT OR REPLACE INTO turn (id, key) VALUES (1, ?)", chat);
		},
		async say({ text, typingMs, thinkingMs, to }) {
			const { at: where, quote, address } = aim(to);
			const out = channel(where.channel);
			if (wait) {
				await wait(thinkingMs);
				for (let left = typingMs; left > 0; left -= TYPING_MS) {
					await out.typing(address);
					await wait(Math.min(left, TYPING_MS));
				}
			}
			const sent = await out.send(address, text, quote);
			const at = clock();
			record(where.key, sent, address.thread, "assistant", text, at);
			options.log({ id: crypto.randomUUID(), role: "assistant", text, at });
		},
		direct() {
			const chat = current();
			if (chat === null) return null;
			const [found] = v.parse(
				Direct,
				sql.exec("SELECT direct FROM chats WHERE key = ?", chat).toArray(),
			);
			return found ? found.direct === 1 : null;
		},
		where(to) {
			if (to === null) return home() === null ? null : { direct: true, comment: false };
			const found = answered(to);
			return found ? { direct: found.direct === 1, comment: found.comment === 1 } : null;
		},
		async sticker(url, to) {
			const { at: where, quote, address } = aim(to);
			await channel(where.channel).sticker(address, url, quote);
		},
		async photo(image, text, to) {
			const { at: where, quote, address } = aim(to);
			const sent = await channel(where.channel).photo(address, image, quote);
			const at = clock();
			record(where.key, sent, address.thread, "assistant", text, at);
			options.log({ id: crypto.randomUUID(), role: "assistant", text, at });
		},
		async unsend() {
			const [sent] = v.parse(
				Sent,
				sql
					.exec(
						"SELECT ref, chat, message_id, text, at FROM chat WHERE role = 'assistant' ORDER BY ref DESC LIMIT 1",
					)
					.toArray(),
			);
			if (!sent) return "nothing to unsend";
			const now = clock();
			if (now - sent.at > UNSEND_MS) return "too late: it was sent more than two minutes ago";
			const where = row(sent.chat);
			await channel(where.channel).unsend(where.chat_id, sent.message_id);
			sql.exec("DELETE FROM chat WHERE ref = ?", sent.ref);
			options.log({
				id: crypto.randomUUID(),
				role: "assistant",
				text: `（撤回了「${sent.text}」）`,
				at: now,
			});
			return "unsent";
		},
		async react(reaction, to) {
			const found = answered(to);
			if (found === null) throw new Error(`No message #${to}`);
			const where = row(found.chat);
			await channel(where.channel).react(where.chat_id, found.message_id, reaction);
		},
		async reactTo(chat, messageId, reaction) {
			const to = row(chat);
			await channel(to.channel).react(to.chat_id, messageId, reaction);
		},
	};
}
