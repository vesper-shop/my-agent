import type { Channel, InboundReaction, InboundText } from "@my-agent/channels";
import { nodeSql } from "@my-agent/core/testing";
import { describe, expect, it } from "vite-plus/test";
import { createConversation } from "../index";

const DM = "telegram:42";
const GROUP = "telegram:-100";

function setup(sql = nodeSql()) {
	const calls: [string, ...unknown[]][] = [];
	let next = 500;
	const channel: Channel = {
		send: async (to, text, quote) => {
			calls.push(["send", to, text, quote]);
			return String(next++);
		},
		publish: async () => ({ id: "1", refused: null }),
		sticker: async (to, url) => {
			calls.push(["sticker", to, url]);
		},
		photo: async (to, image) => {
			calls.push(["photo", to, await image.text()]);
			return "p1";
		},
		typing: async () => {},
		react: async (chatId, messageId, reaction) => {
			calls.push(["react", chatId, messageId, reaction]);
		},
		unsend: async (chatId, messageId) => {
			calls.push(["unsend", chatId, messageId]);
		},
		image: async () => new Blob(),
		approve: async () => {},
		remove: async () => {},
	};
	const conversation = createConversation({
		sql,
		channel: () => channel,
		log: () => true,
		clock: () => 1000,
		wait: null,
	});
	return { sql, calls, conversation };
}

const text = (fields: Partial<InboundText>): InboundText => ({
	kind: "text",
	channel: "telegram",
	senderId: "42",
	eventId: "1",
	messageId: "1",
	sentAt: 0,
	address: { chatId: "42", thread: null },
	text: "在吗",
	attachment: null,
	quoted: null,
	origin: null,
	from: null,
	addressed: true,
	direct: true,
	...fields,
});

const inGroup = (eventId: string, messageId: string, fields: Partial<InboundText>) =>
	text({
		eventId,
		messageId,
		address: { chatId: "-100", thread: null },
		direct: false,
		...fields,
	});

const say = { typingMs: 0, thinkingMs: 0, to: null };

describe("conversation", () => {
	it("chat tag", () => {
		const { conversation } = setup();
		expect(conversation.receive(text({}), null, [])).toMatchObject({ chat: DM });
		expect(conversation.receive(inGroup("2", "7", {}), null, [])).toMatchObject({ chat: GROUP });
	});

	it("answered chat", async () => {
		const { conversation, calls } = setup();
		const dm = conversation.receive(text({}), null, []);
		const group = conversation.receive(inGroup("2", "7", {}), null, []);
		if (!dm || !group || dm.ref === null || group.ref === null) throw new Error("not logged");
		conversation.begin(DM);
		await conversation.say({ text: "群里", ...say, to: group.ref });
		conversation.begin(GROUP);
		await conversation.say({ text: "私聊", ...say, to: dm.ref });
		await conversation.say({ text: "主动", ...say });
		expect(calls).toEqual([
			["send", { chatId: "-100", thread: null }, "群里", "7"],
			["send", { chatId: "42", thread: null }, "私聊", null],
			["send", { chatId: "42", thread: null }, "主动", null],
		]);
	});

	it("comment thread", async () => {
		const { conversation, calls } = setup();
		const thread = { address: { chatId: "-100", thread: "900" } };
		const post = conversation.receive(inGroup("1", "900", { kind: "post", ...thread }), null, []);
		const comment = conversation.receive(inGroup("2", "901", thread), null, []);
		const chat = conversation.receive(inGroup("3", "902", {}), null, []);
		if (
			!post ||
			!comment ||
			!chat ||
			post.ref === null ||
			comment.ref === null ||
			chat.ref === null
		)
			throw new Error("not logged");
		expect(conversation.where(post.ref)).toEqual({ direct: false, comment: true });
		expect(conversation.where(comment.ref)).toEqual({ direct: false, comment: true });
		expect(conversation.where(chat.ref)).toEqual({ direct: false, comment: false });
		await conversation.say({ text: "评论", ...say, to: comment.ref });
		await conversation.say({ text: "聊天", ...say, to: chat.ref });
		expect(calls).toEqual([
			["send", { chatId: "-100", thread: "900" }, "评论", "901"],
			["send", { chatId: "-100", thread: null }, "聊天", "902"],
		]);
	});

	it("nowhere", async () => {
		const { conversation } = setup();
		conversation.receive(inGroup("1", "7", {}), null, []);
		await expect(conversation.say({ text: "hi", ...say })).rejects.toThrow("No direct chat");
		await expect(conversation.say({ text: "hi", ...say, to: 99 })).rejects.toThrow(
			"No message #99",
		);
		expect(conversation.where(null)).toBeNull();
		expect(conversation.where(99)).toBeNull();
	});

	it("home", () => {
		const { conversation } = setup();
		expect(conversation.home()).toBeNull();
		conversation.receive(inGroup("1", "7", {}), null, []);
		expect(conversation.home()).toBeNull();
		conversation.receive(text({ eventId: "2", sentAt: 1 }), null, []);
		conversation.receive(
			text({ eventId: "3", address: { chatId: "43", thread: null }, sentAt: 2 }),
			null,
			[],
		);
		expect(conversation.home()).toBe("telegram:43");
	});

	it("quote", async () => {
		const { conversation, calls } = setup();
		const mine = conversation.receive(text({ messageId: "5" }), null, []);
		if (!mine || mine.ref === null) throw new Error("not logged");
		conversation.receive(inGroup("2", "5", { text: "同号" }), null, []);
		const quoted = conversation.receive(
			text({ eventId: "3", messageId: "6", quoted: "5" }),
			null,
			[],
		);
		if (!quoted || quoted.ref === null) throw new Error("not logged");
		expect(quoted.text).toContain("在吗");
		expect(quoted.text).not.toContain("同号");
		await conversation.say({ text: "x", ...say, to: mine.ref });
		await conversation.say({ text: "y", ...say, to: mine.ref });
		await conversation.say({ text: "z", ...say, to: quoted.ref });
		expect(calls).toEqual([
			["send", { chatId: "42", thread: null }, "x", "5"],
			["send", { chatId: "42", thread: null }, "y", null],
			["send", { chatId: "42", thread: null }, "z", null],
		]);
	});

	it("unsend", async () => {
		const { conversation, calls } = setup();
		const dm = conversation.receive(text({}), null, []);
		const group = conversation.receive(inGroup("2", "7", {}), null, []);
		if (!dm || !group) throw new Error("not logged");
		await conversation.say({ text: "私聊", ...say, to: dm.ref });
		await conversation.say({ text: "群里", ...say, to: group.ref });
		conversation.begin(DM);
		expect(await conversation.unsend()).toBe("unsent");
		expect(calls.at(-1)).toEqual(["unsend", "-100", "501"]);
	});

	it("photo", async () => {
		const { conversation, calls } = setup();
		conversation.receive(text({}), null, []);
		await conversation.photo(new Blob(["jpeg"]), "（画了一张简笔画：猫）", null);
		expect(calls).toEqual([["photo", { chatId: "42", thread: null }, "jpeg"]]);
		expect(await conversation.unsend()).toBe("unsent");
		expect(calls.at(-1)).toEqual(["unsend", "42", "p1"]);
	});

	it("sticker", async () => {
		const { conversation, calls } = setup();
		conversation.receive(text({}), null, []);
		const group = conversation.receive(inGroup("2", "7", {}), null, []);
		if (!group) throw new Error("not logged");
		await conversation.sticker("s.webp", group.ref);
		expect(calls).toEqual([["sticker", { chatId: "-100", thread: null }, "s.webp"]]);
	});

	it("react", async () => {
		const { conversation, calls } = setup();
		const dm = conversation.receive(text({}), null, []);
		conversation.receive(inGroup("2", "7", {}), null, []);
		if (!dm || dm.ref === null) throw new Error("not logged");
		conversation.begin(GROUP);
		await conversation.reactTo(GROUP, "7", "heart");
		await conversation.react("hug", dm.ref);
		await expect(conversation.react("hug", 99)).rejects.toThrow("No message #99");
		expect(calls).toEqual([
			["react", "-100", "7", "heart"],
			["react", "42", "1", "hug"],
		]);
	});

	it("reaction chat", async () => {
		const { conversation } = setup();
		conversation.receive(text({}), null, []);
		await conversation.say({ text: "hi", ...say });
		const reaction = (fields: Partial<InboundReaction>): InboundReaction => ({
			kind: "reaction",
			channel: "telegram",
			senderId: "42",
			eventId: "9",
			messageId: "500",
			chatId: null,
			emoji: "❤",
			sentAt: 0,
			...fields,
		});
		expect(conversation.receive(reaction({ chatId: "-100" }), null, [])).toMatchObject({
			chat: GROUP,
		});
		expect(conversation.receive(reaction({ eventId: "10" }), null, [])).toMatchObject({
			chat: DM,
		});
		expect(
			conversation.receive(reaction({ eventId: "11", messageId: "404" }), null, []),
		).toMatchObject({ chat: null });
	});

	it("direct", () => {
		const { conversation, sql } = setup();
		conversation.receive(text({}), null, []);
		conversation.receive(inGroup("2", "7", {}), null, []);
		expect(conversation.direct()).toBeNull();
		conversation.begin(GROUP);
		expect(conversation.direct()).toBe(false);
		conversation.begin(DM);
		expect(conversation.direct()).toBe(true);
		conversation.begin("x");
		expect(conversation.direct()).toBeNull();
		expect(sql.exec("SELECT count(*) AS n FROM chats").toArray()).toEqual([{ n: 2 }]);
		expect(conversation.where(null)).toEqual({ direct: true, comment: false });
	});

	it("migration", async () => {
		const sql = nodeSql();
		for (const statement of [
			"CREATE TABLE chat (ref INTEGER PRIMARY KEY, channel TEXT NOT NULL, message_id TEXT NOT NULL, role TEXT NOT NULL, text TEXT NOT NULL, at INTEGER NOT NULL, UNIQUE (channel, message_id))",
			"INSERT INTO chat (ref, channel, message_id, role, text, at) VALUES (3, 'telegram', '5', 'user', '旧的', 0)",
			"CREATE TABLE last_message (id INTEGER PRIMARY KEY, channel TEXT NOT NULL, chat_id TEXT NOT NULL, message_id TEXT NOT NULL, reply_to TEXT, comment INTEGER NOT NULL DEFAULT 0)",
			"INSERT INTO last_message VALUES (1, 'telegram', '42', '5', NULL, 0)",
		])
			sql.exec(statement);
		const { conversation, calls } = setup(sql);
		expect(conversation.current()).toBe(DM);
		expect(conversation.home()).toBe(DM);
		await conversation.say({ text: "接着说", ...say });
		expect(calls).toEqual([["send", { chatId: "42", thread: null }, "接着说", null]]);
		expect(
			sql.exec("SELECT name FROM sqlite_master WHERE name = 'last_message'").toArray(),
		).toEqual([]);
		expect(sql.exec("SELECT ref, chat FROM chat WHERE ref = 3").toArray()).toEqual([
			{ ref: 3, chat: "telegram:?" },
		]);
		const next = conversation.receive(text({ eventId: "2", messageId: "6" }), null, []);
		expect(next?.ref).toBe(5);
	});

	it("threads", async () => {
		const sql = nodeSql();
		for (const statement of [
			"CREATE TABLE chat (ref INTEGER PRIMARY KEY, chat TEXT NOT NULL, message_id TEXT NOT NULL, role TEXT NOT NULL CHECK (role IN ('user', 'assistant')), text TEXT NOT NULL, at INTEGER NOT NULL, UNIQUE (chat, message_id))",
			"INSERT INTO chat (ref, chat, message_id, role, text, at) VALUES (1, 'telegram:-100', '7', 'user', '旧的', 0)",
			"CREATE TABLE chats (key TEXT PRIMARY KEY, channel TEXT NOT NULL CHECK (channel IN ('telegram', 'feishu')), chat_id TEXT NOT NULL, message_id TEXT NOT NULL, reply_to TEXT, comment INTEGER NOT NULL CHECK (comment IN (0, 1)), direct INTEGER NOT NULL CHECK (direct IN (0, 1)), at INTEGER NOT NULL)",
			"INSERT INTO chats VALUES ('telegram:-100', 'telegram', '-100', '7', '7', 1, 0, 0)",
		])
			sql.exec(statement);
		const { conversation, calls } = setup(sql);
		expect(sql.exec("SELECT * FROM chats").toArray()).toEqual([
			{ key: GROUP, channel: "telegram", chat_id: "-100", direct: 0, at: 0 },
		]);
		expect(conversation.where(1)).toEqual({ direct: false, comment: false });
		await conversation.say({ text: "旧的也能回", ...say, to: 1 });
		expect(calls).toEqual([["send", { chatId: "-100", thread: null }, "旧的也能回", "7"]]);
	});
});
