import { DAY, tool, zone, type Sql, type Tool } from "@my-agent/core";
import * as v from "valibot";
import { Importance } from "./entry";
import type { Nowledge, ThreadMessage } from "./nowledge";

export interface DiaryOptions {
	sql: Sql;
	clock: () => number;
	timezone: string;
	nowledge: Nowledge;
	source: string;
}

export interface Diary {
	day: string;
	text: string;
	ago: number;
}

export const recall = (diary: Diary) =>
	`（忽然想起 ${diary.ago} 天前（${diary.day}）的日记：${diary.text}\n聊到相关的事或者找ta时，可以自然地提一句。）`;

const KEEP_MS = 7 * DAY;
const DIARY_DAYS = 3;
const DIARY = "diary";
const WEEK = "week";
const ANNIVERSARIES = [365, 30, 7];
const FADED_DAYS = 7;

const SCHEMA = [
	`CREATE TABLE IF NOT EXISTS messages (id TEXT PRIMARY KEY, role TEXT NOT NULL CHECK (role IN ('user', 'assistant')), text TEXT NOT NULL, at INTEGER NOT NULL, day TEXT NOT NULL)`,
	`CREATE TABLE IF NOT EXISTS diaries (day TEXT PRIMARY KEY, text TEXT NOT NULL, written_at INTEGER NOT NULL)`,
	`CREATE TABLE IF NOT EXISTS weeks (start TEXT PRIMARY KEY, text TEXT NOT NULL, written_at INTEGER NOT NULL)`,
];

const DayRows = v.array(v.object({ day: v.string() }));
const DiaryRows = v.array(v.object({ day: v.string(), text: v.string() }));
const TextRows = v.array(v.object({ text: v.string() }));
const MessageRows = v.array(
	v.object({
		id: v.string(),
		role: v.picklist(["user", "assistant"]),
		text: v.string(),
		at: v.number(),
	}),
);
const Day = v.pipe(v.string(), v.isoDate());

const shift = (day: string, days: number) =>
	new Date(Date.parse(day) + days * DAY).toISOString().slice(0, 10);
const monday = (day: string) => shift(day, -((new Date(Date.parse(day)).getUTCDay() + 6) % 7));

export function createDiary({ sql, clock, timezone, nowledge, source }: DiaryOptions) {
	const local = zone(timezone);
	for (const statement of SCHEMA) sql.exec(statement);
	const threadId = (day: string) => `${source}-${day}`;

	function dayLog(day: string) {
		return v.parse(
			MessageRows,
			sql.exec("SELECT id, role, text, at FROM messages WHERE day = ? ORDER BY at", day).toArray(),
		);
	}

	function between(from: string, to: string) {
		return v.parse(
			DiaryRows,
			sql
				.exec("SELECT day, text FROM diaries WHERE day >= ? AND day <= ? ORDER BY day", from, to)
				.toArray(),
		);
	}

	function week(today: string) {
		const start = monday(shift(today, -8));
		const end = shift(start, 6);
		if (sql.exec("SELECT 1 FROM weeks WHERE start = ?", start).toArray().length) return null;
		const diaries = between(start, end);
		if (!diaries.length) return null;
		return `再用 write_week 总结 ${start} 到 ${end} 这一周（start: ${start}）。这一周的日记：\n${diaries.map((d) => `${d.day}：${d.text}`).join("\n")}`;
	}

	const tools: Tool[] = [
		tool(
			"read_thread",
			"Read the original conversation of a day (YYYY-MM-DD), 30 messages at a time.",
			v.object({ day: Day, offset: v.optional(v.pipe(v.number(), v.integer(), v.minValue(0)), 0) }),
			({ day, offset }) => nowledge.readThread(threadId(day), offset),
		),
		tool(
			"write_diary",
			"Write your diary for a day, in your own voice: what happened, how it felt, the peak and how it ended.",
			v.object({
				day: Day,
				text: v.pipe(v.string(), v.nonEmpty(), v.maxLength(800)),
				importance: v.pipe(Importance, v.description("How much the day mattered to you, 0–1")),
			}),
			async ({ day, text, importance }) => {
				await nowledge.add({
					title: `日记 ${day}`,
					content: text,
					importance,
					labels: [DIARY],
					unitType: "event",
					eventStart: day,
				});
				sql.exec(
					"INSERT OR REPLACE INTO diaries (day, text, written_at) VALUES (?, ?, ?)",
					day,
					text,
					clock(),
				);
				return `diary for ${day} saved`;
			},
		),
		tool(
			"write_week",
			"Sum up a week (start is its Monday, YYYY-MM-DD) from its diaries, in your own voice: what it was like between you two, what changed, what stayed with you.",
			v.object({
				start: Day,
				text: v.pipe(v.string(), v.nonEmpty(), v.maxLength(600)),
				importance: v.pipe(Importance, v.description("How much the week mattered to you, 0–1")),
			}),
			async ({ start, text, importance }) => {
				await nowledge.add({
					title: `这一周 ${start}`,
					content: text,
					importance,
					labels: [WEEK],
					unitType: "event",
					eventStart: start,
				});
				sql.exec(
					"INSERT OR REPLACE INTO weeks (start, text, written_at) VALUES (?, ?, ?)",
					start,
					text,
					clock(),
				);
				return `week of ${start} saved`;
			},
		),
	];

	return {
		tools,
		log: (m: ThreadMessage) =>
			sql
				.exec(
					"INSERT OR IGNORE INTO messages (id, role, text, at, day) VALUES (?, ?, ?, ?, ?) RETURNING id",
					m.id,
					m.role,
					m.text,
					m.at,
					local.day(m.at),
				)
				.toArray().length > 0,
		recent: (limit: number) =>
			v
				.parse(
					TextRows,
					sql
						.exec("SELECT text FROM messages WHERE role = 'user' ORDER BY at DESC LIMIT ?", limit)
						.toArray(),
				)
				.map((m) => m.text)
				.reverse(),
		spoke: (since: number) =>
			sql
				.exec("SELECT 1 FROM messages WHERE role = 'assistant' AND at >= ? LIMIT 1", since)
				.toArray().length > 0,
		nightly: async () => {
			const now = clock();
			const days = Array.from({ length: DIARY_DAYS }, (_, i) => local.day(now - (i + 1) * DAY));
			const written = new Set(
				v.parse(DayRows, sql.exec("SELECT day FROM diaries").toArray()).map((r) => r.day),
			);
			const due = days.filter((day) => !written.has(day) && dayLog(day).length);
			for (const day of due) await nowledge.syncThread(threadId(day), `聊天 ${day}`, dayLog(day));
			sql.exec("DELETE FROM messages WHERE at < ?", now - KEEP_MS);
			return {
				days: due.length
					? `先用 read_thread 回顾 ${due.join("、")} 的聊天，再为每一天用 write_diary 写日记：用你自己的口吻，写发生了什么、你的感受、最强烈的时刻和结尾；越早的一天写得越简略，记忆会淡。然后用 remember 一条条记下这几天值得长期记住的事（先 recall 看看是否已经记过）：关于对方的；你自己说过、人设里没有的喜好、经历和看法（about: self），免得以后说岔；你们之间新出现的梗、昵称和约定（about: us）。`
					: null,
				week: week(local.day(now)),
			};
		},
		reminisce: (): Diary | null => {
			const today = Date.parse(local.day(clock()));
			const ago = (day: string) => Math.round((today - Date.parse(day)) / DAY);
			const diaries = v
				.parse(DiaryRows, sql.exec("SELECT day, text FROM diaries").toArray())
				.filter((d) => ago(d.day) >= FADED_DAYS);
			const anniversary = diaries.find((d) => ANNIVERSARIES.includes(ago(d.day)));
			const picked = anniversary
				? anniversary
				: diaries[Math.floor(Math.random() * diaries.length)];
			if (!picked) return null;
			return { ...picked, ago: ago(picked.day) };
		},
	};
}
