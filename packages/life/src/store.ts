import { DAY, living, sinceDawn, type Sql } from "@my-agent/core";
import * as v from "valibot";

export type Phone = "free" | "glance" | "away";
export const PHONES: [Phone, ...Phone[]] = ["free", "glance", "away"];
const PHONE_WORD: Record<Phone, string> = { free: "", glance: "，偶尔看手机", away: "，手机收着" };

const SCHEMA = [
	`CREATE TABLE IF NOT EXISTS life (day TEXT NOT NULL, start TEXT NOT NULL, end TEXT NOT NULL, what TEXT NOT NULL, place TEXT NOT NULL, phone TEXT NOT NULL, surprise INTEGER, PRIMARY KEY (day, start))`,
	`CREATE TABLE IF NOT EXISTS moments (id INTEGER PRIMARY KEY, day TEXT NOT NULL, at TEXT NOT NULL, text TEXT NOT NULL)`,
	`CREATE TABLE IF NOT EXISTS ongoing (id INTEGER PRIMARY KEY, what TEXT NOT NULL, since TEXT NOT NULL, until TEXT)`,
];

const Blocks = v.array(
	v.object({
		day: v.string(),
		start: v.string(),
		end: v.string(),
		what: v.string(),
		place: v.string(),
		phone: v.picklist(PHONES),
		surprise: v.nullable(v.number()),
	}),
);
const Moments = v.array(v.object({ day: v.string(), at: v.string(), text: v.string() }));
const Ongoing = v.array(
	v.object({ id: v.number(), what: v.string(), since: v.string(), until: v.nullable(v.string()) }),
);

export type Thread = v.InferOutput<typeof Ongoing>[number];

export type Row = v.InferOutput<typeof Blocks>[number];

export interface Planned {
	start: string;
	end: string;
	what: string;
	place: string;
	phone: Phone;
	surprise: number | null;
}

export const thread = (t: Thread) =>
	`#${t.id} ${t.what}（${t.since} 起${t.until === null ? "" : `，${t.until} 收尾`}）`;

export const line = (r: Row) => `${r.start}–${r.end} ${r.what}（${r.place}${PHONE_WORD[r.phone]}）`;

export type Store = ReturnType<typeof createStore>;

export function createStore(sql: Sql, clock: () => number, timezone: string) {
	for (const statement of SCHEMA) sql.exec(statement);
	const local = living(timezone);
	const ago = (days: number) => local.day(clock() - days * DAY);
	return {
		ago,
		blocks: (where: string, ...bindings: (string | number)[]) =>
			v
				.parse(
					Blocks,
					sql
						.exec(
							`SELECT day, start, end, what, place, phone, surprise FROM life WHERE ${where}`,
							...bindings,
						)
						.toArray(),
				)
				.sort((a, b) => a.day.localeCompare(b.day) || sinceDawn(a.start) - sinceDawn(b.start)),
		moments: (since: string) =>
			v.parse(
				Moments,
				sql.exec("SELECT day, at, text FROM moments WHERE day >= ? ORDER BY id", since).toArray(),
			),
		ongoing: (since: string) =>
			v.parse(
				Ongoing,
				sql
					.exec(
						"SELECT id, what, since, until FROM ongoing WHERE until IS NULL OR until >= ? ORDER BY id",
						since,
					)
					.toArray(),
			),
		begin(what: string, day: string) {
			sql.exec("INSERT INTO ongoing (what, since) VALUES (?, ?)", what, day);
		},
		end(id: number, day: string) {
			return (
				sql
					.exec("UPDATE ongoing SET until = ? WHERE id = ? AND until IS NULL RETURNING id", day, id)
					.toArray().length > 0
			);
		},
		plan(day: string, keep: number, planned: Planned[]) {
			sql.exec("DELETE FROM life WHERE day = ? OR day < ?", day, ago(keep));
			sql.exec("DELETE FROM moments WHERE day < ?", ago(keep));
			sql.exec("DELETE FROM ongoing WHERE until < ?", ago(keep));
			for (const b of planned)
				sql.exec(
					"INSERT INTO life (day, start, end, what, place, phone, surprise) VALUES (?, ?, ?, ?, ?, ?, ?)",
					day,
					b.start,
					b.end,
					b.what,
					b.place,
					b.phone,
					b.surprise,
				);
		},
		note(day: string, at: string, text: string) {
			sql.exec("INSERT INTO moments (day, at, text) VALUES (?, ?, ?)", day, at, text);
		},
		settle(day: string, start: string) {
			sql.exec("UPDATE life SET surprise = NULL WHERE day = ? AND start = ?", day, start);
		},
	};
}
