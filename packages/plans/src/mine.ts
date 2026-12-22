import { DAY, MINUTE, tool, zone, type Sql, type Tool } from "@my-agent/core";
import * as v from "valibot";

export interface MineOptions {
	sql: Sql;
	clock: () => number;
	timezone: string;
	theirs: string;
	changed: () => Promise<void>;
}

const PERIOD = { once: 0, daily: DAY, weekly: 7 * DAY };
const LIMIT = 20;

const Repeat = v.picklist(["once", "daily", "weekly"]);
const Rows = v.array(
	v.object({ id: v.number(), note: v.string(), at: v.number(), repeat: Repeat }),
);

export function createMine({ sql, clock, timezone, theirs, changed }: MineOptions) {
	sql.exec(
		`CREATE TABLE IF NOT EXISTS tasks (id INTEGER PRIMARY KEY, note TEXT NOT NULL, at INTEGER NOT NULL, repeat TEXT NOT NULL CHECK (repeat IN ('once', 'daily', 'weekly')))`,
	);
	const local = zone(timezone).time;
	const { minutes } = zone(theirs);
	const list = () =>
		v.parse(Rows, sql.exec("SELECT id, note, at, repeat FROM tasks ORDER BY at").toArray());

	const tools: Tool[] = [
		tool(
			"schedule",
			`Promise to do something later, e.g. wake the user up, ask how the interview went, or say good morning every day. At that time you are woken with the note and decide what to send. Times are ISO 8601 with an offset. Your timezone is ${timezone} and theirs is ${theirs}: anything about their day, like waking them or good morning, goes by their clock. To move a task, cancel it and schedule again.`,
			v.object({
				note: v.pipe(
					v.string(),
					v.nonEmpty(),
					v.maxLength(200),
					v.description("What to do then, written to your future self"),
				),
				at: v.pipe(
					v.string(),
					v.isoTimestamp(),
					v.description("First time, e.g. 2026-12-08T08:00:00+08:00"),
				),
				repeat: Repeat,
			}),
			async ({ note, at, repeat }) => {
				const time = Date.parse(at);
				if (time <= clock()) throw new Error(`${at} has already passed`);
				if (list().length >= LIMIT) throw new Error(`At most ${LIMIT} scheduled tasks`);
				sql.exec("INSERT INTO tasks (note, at, repeat) VALUES (?, ?, ?)", note, time, repeat);
				await changed();
				return `scheduled for ${local(time)}`;
			},
		),
		tool("list_scheduled", "List what you have promised to do later.", v.object({}), async () => {
			const tasks = list();
			return tasks.length
				? tasks.map((t) => `[${t.id}] ${local(t.at)} ${t.repeat}：${t.note}`).join("\n")
				: "nothing scheduled";
		}),
		tool(
			"cancel_scheduled",
			"Cancel a scheduled task.",
			v.object({ id: v.pipe(v.number(), v.integer()) }),
			async ({ id }) => {
				sql.exec("DELETE FROM tasks WHERE id = ?", id);
				await changed();
				return `task ${id} cancelled`;
			},
		),
	];

	return {
		tools,
		next() {
			const [first] = list();
			return first ? first.at : null;
		},
		due(now: number) {
			const due = list().filter((t) => t.at <= now);
			for (const t of due) {
				if (t.repeat === "once") sql.exec("DELETE FROM tasks WHERE id = ?", t.id);
				else {
					const period = PERIOD[t.repeat];
					const later = t.at + Math.ceil((now - t.at + 1) / period) * period;
					const drift = ((minutes(later) - minutes(t.at) + 2160) % 1440) - 720;
					const next = later - drift * MINUTE;
					sql.exec("UPDATE tasks SET at = ? WHERE id = ?", next, t.id);
				}
			}
			if (!due.length) return null;
			return `（到了你之前约好的时间）\n${due.map((t) => `- ${t.note}`).join("\n")}\n按约定去做，用 send 发给对方；如果情况变了、已经不合适，就不发。`;
		},
	};
}
