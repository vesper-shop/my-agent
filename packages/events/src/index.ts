import type { Sql } from "@my-agent/core";
import * as v from "valibot";

export interface Notice {
	id: string;
	text: string;
	at: number;
	quiet: boolean;
}

export interface Event extends Notice {
	chat: string | null;
	ref: number | null;
	user: boolean;
}

export interface Events {
	push(event: Event): void;
	queued(
		home: string | null,
	): { chat: string | null; ids: string[]; input: string; said: string } | null;
	replying(): boolean;
	answering(): boolean;
	answer(): number | null;
	done(ids: string[], fresh: boolean): void;
	settle(): void;
}

const SCHEMA = [
	"CREATE TABLE IF NOT EXISTS events (id TEXT PRIMARY KEY, ref INTEGER, text TEXT NOT NULL, at INTEGER NOT NULL, user INTEGER NOT NULL CHECK (user IN (0, 1)), quiet INTEGER NOT NULL CHECK (quiet IN (0, 1)))",
	"CREATE TABLE IF NOT EXISTS replying (id INTEGER PRIMARY KEY CHECK (id = 0), them INTEGER NOT NULL DEFAULT 0 CHECK (them IN (0, 1)), ref INTEGER)",
];
const QUIET =
	"ALTER TABLE events ADD COLUMN quiet INTEGER NOT NULL DEFAULT 0 CHECK (quiet IN (0, 1))";
const CHAT = "ALTER TABLE events ADD COLUMN chat TEXT";
const THEM =
	"ALTER TABLE replying ADD COLUMN them INTEGER NOT NULL DEFAULT 0 CHECK (them IN (0, 1))";
const REF = "ALTER TABLE replying ADD COLUMN ref INTEGER";
const Turn = v.array(v.object({ user: v.number(), ref: v.nullable(v.number()) }));
const Answer = v.array(v.object({ ref: v.nullable(v.number()) }));

const Chats = v.array(v.object({ chat: v.nullable(v.string()) }));
const Rows = v.array(
	v.object({
		id: v.string(),
		ref: v.nullable(v.number()),
		text: v.string(),
		at: v.number(),
		user: v.picklist([0, 1]),
	}),
);

const clock = (timezone: string, year: boolean) =>
	new Intl.DateTimeFormat("zh-CN", {
		timeZone: timezone,
		...(year ? { year: "numeric" } : {}),
		month: "numeric",
		day: "numeric",
		weekday: "short",
		hour: "2-digit",
		minute: "2-digit",
		hourCycle: "h23",
	});

export function stamper(
	timezone: string,
	theirs: string,
): (at: number, ref: number | null) => string {
	const mine = clock(timezone, true);
	const other = theirs === timezone ? null : clock(theirs, false);
	return (at, ref) =>
		`[${ref === null ? "" : `#${ref} `}${mine.format(at)}${other === null ? "" : `，ta那边 ${other.format(at)}`}]`;
}

export interface EventsOptions {
	sql: Sql;
	timezone: string;
	theirs: string;
}

export function createEvents({ sql, timezone, theirs }: EventsOptions): Events {
	const stamp = stamper(timezone, theirs);
	for (const statement of SCHEMA) sql.exec(statement);
	if (!sql.exec("SELECT 1 FROM pragma_table_info('events') WHERE name = 'quiet'").toArray().length)
		sql.exec(QUIET);
	if (!sql.exec("SELECT 1 FROM pragma_table_info('events') WHERE name = 'chat'").toArray().length)
		sql.exec(CHAT);
	if (!sql.exec("SELECT 1 FROM pragma_table_info('replying') WHERE name = 'them'").toArray().length)
		sql.exec(THEM);
	if (!sql.exec("SELECT 1 FROM pragma_table_info('replying') WHERE name = 'ref'").toArray().length)
		sql.exec(REF);
	return {
		push({ id, chat, text, at, ref, user, quiet }) {
			sql.exec(
				"INSERT OR IGNORE INTO events (id, chat, ref, text, at, user, quiet) VALUES (?, ?, ?, ?, ?, ?, ?)",
				id,
				chat,
				ref,
				text,
				at,
				user ? 1 : 0,
				quiet ? 1 : 0,
			);
		},
		queued(home) {
			const [first] = v.parse(
				Chats,
				sql
					.exec("SELECT coalesce(chat, ?) AS chat FROM events ORDER BY at LIMIT 1", home)
					.toArray(),
			);
			if (!first) return null;
			const rows = v.parse(
				Rows,
				sql
					.exec(
						"SELECT id, ref, text, at, user FROM events WHERE coalesce(chat, ?) IS ? ORDER BY at",
						home,
						first.chat,
					)
					.toArray(),
			);
			return {
				chat: first.chat,
				ids: rows.map((e) => e.id),
				input: rows.map((e) => `${stamp(e.at, e.ref)} ${e.text}`).join("\n"),
				said: rows
					.filter((e) => e.user)
					.map((e) => e.text)
					.join("\n"),
			};
		},
		replying: () => sql.exec("SELECT 1 FROM replying").toArray().length > 0,
		answering: () => sql.exec("SELECT 1 FROM replying WHERE them = 1").toArray().length > 0,
		answer() {
			const [open] = v.parse(Answer, sql.exec("SELECT ref FROM replying").toArray());
			return open ? open.ref : null;
		},
		done(ids, fresh) {
			if (fresh) sql.exec("DELETE FROM replying");
			for (const id of ids) {
				const [event] = v.parse(
					Turn,
					sql.exec("SELECT user, ref FROM events WHERE id = ? AND quiet = 0", id).toArray(),
				);
				if (event)
					sql.exec(
						"INSERT INTO replying (id, them, ref) VALUES (0, ?, ?) ON CONFLICT (id) DO UPDATE SET them = max(them, excluded.them), ref = coalesce(excluded.ref, ref)",
						event.user,
						event.ref,
					);
				sql.exec("DELETE FROM events WHERE id = ?", id);
			}
		},
		settle() {
			sql.exec("DELETE FROM replying");
		},
	};
}
