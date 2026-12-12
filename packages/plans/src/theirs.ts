import { DAY, HOUR, tool, zone, type Sql, type Tool } from "@my-agent/core";
import { noul, type Decide, type Questions } from "@my-agent/decide";
import * as v from "valibot";

export interface TheirsOptions {
	sql: Sql;
	clock: () => number;
	timezone: string;
	decide: Decide | null;
	changed: () => Promise<void>;
}

type Kind = "due" | "care";
const STAGES: Record<Kind, number[]> = {
	due: [-7 * DAY, -3 * DAY, -DAY, -3 * HOUR, HOUR],
	care: [DAY],
};
const AHEAD = 7 * DAY;
const LIMIT = 30;
const MENTIONED = 0.5;

const SCHEMA = `CREATE TABLE IF NOT EXISTS agenda (id INTEGER PRIMARY KEY, kind TEXT NOT NULL CHECK (kind IN ('due', 'care')), what TEXT NOT NULL, at INTEGER NOT NULL, remind INTEGER NOT NULL)`;

const Rows = v.array(
	v.object({
		id: v.number(),
		kind: v.picklist(["due", "care"]),
		what: v.string(),
		at: v.number(),
		remind: v.number(),
	}),
);
const Soonest = v.tuple([v.object({ remind: v.nullable(v.number()) })]);

function after(kind: Kind, at: number, now: number) {
	const times = STAGES[kind].map((offset) => at + offset).filter((t) => t > now);
	return times.length ? Math.min(...times) : null;
}

const MENTIONS: Questions = {
	timed: {
		type: "noul",
		instructions:
			"Does `said` mention something `user` has to hand in, finish or attend by a certain time, such as a deadline, exam, interview or appointment?",
		criteria: {
			true: "A thing of theirs with a date or time, said or clearly implied",
			false: "No such thing, or only something already over",
		},
	},
	worry: {
		type: "noul",
		instructions:
			"Does `said` mention something weighing on `user`, with no set time, that a close friend would ask about again a day later?",
		criteria: {
			true: "Feeling unwell or worn out, a fight or falling-out, stress, bad news, a worry",
			false: "Nothing like that, or only a passing grumble",
		},
	},
};
const Mentions = v.object({ timed: noul, worry: noul });

export function createTheirs({ sql, clock, timezone, decide, changed }: TheirsOptions) {
	sql.exec(SCHEMA);
	let mentioned = { timed: false, worry: false };
	const local = zone(timezone).time;
	const list = () =>
		v.parse(Rows, sql.exec("SELECT id, kind, what, at, remind FROM agenda ORDER BY at").toArray());
	const add = async (kind: Kind, what: string, at: number) => {
		const remind = after(kind, at, clock());
		if (remind === null) throw new Error(`${local(at)} is already over`);
		if (list().length >= LIMIT) throw new Error(`At most ${LIMIT} tracked things`);
		sql.exec(
			"INSERT INTO agenda (kind, what, at, remind) VALUES (?, ?, ?, ?)",
			kind,
			what,
			at,
			remind,
		);
		mentioned = { timed: false, worry: false };
		await changed();
	};
	const left = (at: number) => {
		const ms = at - clock();
		if (ms < 0) return "已经过了";
		if (ms < DAY) return `还有 ${Math.max(1, Math.round(ms / HOUR))} 小时`;
		return `还有 ${Math.round(ms / DAY)} 天`;
	};

	const tools: Tool[] = [
		tool(
			"track",
			`Keep one of the user's own important things in mind: a deadline, exam, interview or appointment they mentioned or that came in their mail. You will be reminded a week, three days, a day and three hours before, and an hour after to ask how it went. Times are ISO 8601 with an offset. They live in ${timezone}: a time they mention is their local time unless they say otherwise. Check list_agenda first so you do not track it twice.`,
			v.object({
				what: v.pipe(
					v.string(),
					v.nonEmpty(),
					v.maxLength(120),
					v.description("What it is, e.g. COMP3003 coursework 2 due"),
				),
				at: v.pipe(
					v.string(),
					v.isoTimestamp(),
					v.description("When it is due or happens, e.g. 2026-12-11T15:00:00+08:00"),
				),
			}),
			async ({ what, at }) => {
				const time = Date.parse(at);
				await add("due", what, time);
				return `tracking ${what}, ${local(time)}`;
			},
		),
		tool(
			"follow_up",
			"Keep something that is weighing on the user in mind, with no set time: feeling unwell, a fight, stress, bad news. You will be reminded a day later to ask how it is going.",
			v.object({
				what: v.pipe(
					v.string(),
					v.nonEmpty(),
					v.maxLength(120),
					v.description("What it is, e.g. 和室友吵架了"),
				),
			}),
			async ({ what }) => {
				await add("care", what, clock());
				return `will ask about ${what} tomorrow`;
			},
		),
		tool(
			"list_agenda",
			"List the user's things you are keeping in mind.",
			v.object({}),
			async () => {
				const rows = list();
				return rows.length
					? rows
							.map((r) =>
								r.kind === "care"
									? `[${r.id}] 惦记着：${r.what}`
									: `[${r.id}] ${local(r.at)}（${left(r.at)}）：${r.what}`,
							)
							.join("\n")
					: "nothing tracked";
			},
		),
		tool(
			"finish",
			"Stop reminding about a tracked thing: it is done, cancelled, or the user asked you to drop it.",
			v.object({ id: v.pipe(v.number(), v.integer()) }),
			async ({ id }) => {
				sql.exec("DELETE FROM agenda WHERE id = ?", id);
				await changed();
				return `${id} finished`;
			},
		),
	];

	return {
		tools,
		async weigh(said: string) {
			if (decide === null) return;
			const { timed, worry } = v.parse(Mentions, await decide({ said }, MENTIONS));
			mentioned = {
				timed: mentioned.timed || timed.noul >= MENTIONED,
				worry: mentioned.worry || worry.noul >= MENTIONED,
			};
		},
		brief() {
			const now = clock();
			const soon = list().filter((r) => r.at - now < AHEAD);
			const { timed, worry } = mentioned;
			mentioned = { timed: false, worry: false };
			return [
				`## 你替ta记着的事\n${soon.length ? soon.map((r) => (r.kind === "care" ? `- 惦记着：${r.what}` : `- ${r.what}：${local(r.at)}，${left(r.at)}`)).join("\n") : "（一周内没有）"}`,
				...(timed
					? ["ta刚才提到一件有时间的事。还没记的话，用 track 记下；时间不清楚就顺口问一句。"]
					: []),
				...(worry
					? ["ta刚才提到一件让ta烦心的事。还没记的话，用 follow_up 记下，明天问问ta好些没有。"]
					: []),
			].join("\n\n");
		},
		next() {
			const [{ remind }] = v.parse(
				Soonest,
				sql.exec("SELECT MIN(remind) AS remind FROM agenda").toArray(),
			);
			return remind;
		},
		due(now: number) {
			const due = list().filter((row) => row.remind <= now);
			for (const row of due) {
				const remind = after(row.kind, row.at, now);
				if (remind === null) sql.exec("DELETE FROM agenda WHERE id = ?", row.id);
				else sql.exec("UPDATE agenda SET remind = ? WHERE id = ?", remind, row.id);
			}
			if (!due.length) return null;
			const lines = due.map((r) =>
				r.kind === "care"
					? `- ${r.what}：ta昨天说起的，问问ta现在好些没有`
					: r.at <= now
						? `- ${r.what}：已经过了，问问ta怎么样`
						: `- ${r.what}：${local(r.at)}，${left(r.at)}`,
			);
			return `（你替ta记着的事）\n${lines.join("\n")}\n像朋友一样提醒ta，越近越上心，问问进度。ta说做完了或不用管了，就用 finish 标掉。`;
		},
	};
}
