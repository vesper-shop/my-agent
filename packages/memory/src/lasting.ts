import { choice, noul, score, type Decide, type Questions } from "@my-agent/decide";
import { HOUR, tool, zone, type Sql, type Tool } from "@my-agent/core";
import * as v from "valibot";
import { ABOUT, Importance, LABEL, QUERY, line, type About } from "./entry";
import type { Nowledge, Recalled } from "./nowledge";

export interface LastingOptions {
	sql: Sql;
	clock: () => number;
	timezone: string;
	nowledge: Nowledge;
	decide: Decide | null;
}

const MEMO_LIMIT = 150;
const RECALL_LIMIT = 5;
const RECALL_THRESHOLD = 0.6;

const SCHEMA = `CREATE TABLE IF NOT EXISTS memos (id INTEGER PRIMARY KEY, content TEXT NOT NULL, created_at INTEGER NOT NULL, expires_at INTEGER NOT NULL)`;

const IdRow = v.tuple([v.object({ id: v.number() })]);
const MemoRows = v.array(v.object({ id: v.number(), content: v.string() }));

type Kind = "fact" | "preference" | "event" | "plan";
const KINDS: [Kind, ...Kind[]] = ["fact", "preference", "event", "plan"];
const KIND_WORD: Record<Kind, string> = {
	fact: "关于对方的事实",
	preference: "对方的喜好",
	event: "对方经历的事",
	plan: "对方的打算",
};
const IMPORTANCE = ["Trivial", "Minor", "Worth knowing", "Important", "Life-changing"];
const WORTH_THRESHOLD = 0.5;

const WORTH: Questions = {
	lasting: {
		type: "noul",
		instructions:
			"Does `said` tell something about the user that a close friend would still keep in mind weeks later?",
		criteria: {
			true: "Who they are, what they like or dislike, something that happened to them, or a plan",
			false: "Small talk, a passing mood, or something that only matters right now",
		},
	},
	kind: {
		type: "choice",
		instructions: "What kind of thing about the user is it?",
		criteria: {
			fact: "Who they are: background, people around them, their situation",
			preference: "What they like or dislike, or how they want to be treated",
			event: "Something that happened to them",
			plan: "Something they intend to do or have scheduled",
		},
	},
	importance: {
		type: "score",
		instructions: "How much would it matter to remember it?",
		criteria: IMPORTANCE,
	},
	shared: {
		type: "noul",
		instructions:
			"Does `said` start or use something just between the user and their companion: an inside joke, a nickname, a promise or a little ritual?",
		criteria: {
			true: "Something only the two of them would get, or an agreement between them",
			false: "Nothing like that",
		},
	},
};
const WorthAnswers = v.object({
	shared: noul,
	lasting: noul,
	kind: choice(KINDS),
	importance: score(IMPORTANCE),
});

export function createLasting({ sql, clock, timezone, nowledge, decide }: LastingOptions) {
	sql.exec(SCHEMA);
	let recalled: Recalled[] = [];
	let known: { profile: string[]; self: string[]; us: string[] } | null = null;
	let worth: { kind: Kind; importance: number } | null = null;
	let shared = false;

	const load = async () => {
		if (known === null) {
			const contents = async (about: About) =>
				(await nowledge.labeled(LABEL[about], QUERY[about])).map((r) => r.content);
			known = {
				profile: await contents("them"),
				self: await contents("self"),
				us: await contents("us"),
			};
		}
		return known;
	};

	function memos() {
		sql.exec("DELETE FROM memos WHERE expires_at <= ?", clock());
		return v.parse(MemoRows, sql.exec("SELECT id, content FROM memos ORDER BY id").toArray());
	}

	const tools: Tool[] = [
		tool(
			"add_memory",
			`Keep a short temporary note for yourself (≤ ${MEMO_LIMIT} characters), e.g. something to follow up on. It expires after ttl_hours.`,
			v.object({
				content: v.pipe(v.string(), v.nonEmpty(), v.maxLength(MEMO_LIMIT)),
				ttl_hours: v.pipe(v.number(), v.minValue(1), v.maxValue(72)),
			}),
			async ({ content, ttl_hours }) => {
				const now = clock();
				const [row] = v.parse(
					IdRow,
					sql
						.exec(
							"INSERT INTO memos (content, created_at, expires_at) VALUES (?, ?, ?) RETURNING id",
							content,
							now,
							now + ttl_hours * HOUR,
						)
						.toArray(),
				);
				return `memo ${row.id} saved`;
			},
		),
		tool(
			"delete_memory",
			"Delete a temporary note you no longer need.",
			v.object({ id: v.pipe(v.number(), v.integer()) }),
			async ({ id }) => {
				sql.exec("DELETE FROM memos WHERE id = ?", id);
				return `memo ${id} deleted`;
			},
		),
		tool(
			"recall",
			"Search your long-term memory and diaries. Use it before saying you don't remember or don't know something about them, and when they ask what you remember. Search with the few words the thing would have been noted under, not their whole sentence; if nothing comes up, try other words before deciding you never knew. Diaries name their day; read_thread replays that day's conversation.",
			v.object({ query: v.pipe(v.string(), v.nonEmpty()) }),
			async ({ query }) => {
				const found = await nowledge.search(query, 8, 0);
				return found.length ? found.map(line).join("\n") : "nothing found";
			},
		),
		tool(
			"remember",
			"Keep something in long-term memory, one thing per call; recall first to avoid duplicates. Write it the way you would remember it, in Chinese, calling them ta: never 用户, 助手 or he/she. About them: a fact, preference, event or plan of theirs. About yourself: something you said about yourself that your character does not already say (a taste, a story, an opinion), so you stay consistent. About us: something just between you two, such as an inside joke, a nickname, a promise or a ritual.",
			v.object({
				content: v.pipe(v.string(), v.nonEmpty(), v.maxLength(300)),
				about: v.picklist(ABOUT),
				kind: v.picklist(KINDS),
				importance: Importance,
			}),
			async ({ content, about, kind, importance }) => {
				await nowledge.add({
					title: zone(timezone).day(clock()),
					content,
					importance,
					labels: [LABEL[about]],
					unitType: kind,
					eventStart: null,
				});
				known = null;
				return "remembered";
			},
		),
	];

	return {
		tools,
		changed: () => (known = null),
		recall: async (cue: string) => {
			recalled = await nowledge.search(cue, RECALL_LIMIT, RECALL_THRESHOLD);
		},
		weigh: async (cue: string) => {
			if (decide === null) return;
			const answers = v.parse(WorthAnswers, await decide({ said: cue }, WORTH));
			const { lasting, kind, importance } = answers;
			shared = shared || answers.shared.noul >= WORTH_THRESHOLD;
			if (lasting.noul >= WORTH_THRESHOLD)
				worth = {
					kind: kind.choice,
					importance: Math.round((importance.score / (IMPORTANCE.length - 1)) * 10) / 10,
				};
		},
		prompt: async () => {
			const { profile, self, us } = await load();
			const list = (items: string[]) => items.map((p) => `- ${p}`).join("\n");
			const notes = memos();
			return [
				`## 你知道的关于对方的事\n${profile.length ? list(profile) : "（还不多）"}`,
				...(self.length ? [`## 你说过的关于自己的事\n${list(self)}\n前后要一致。`] : []),
				...(us.length ? [`## 你们之间的\n${list(us)}\n合适的时候自然地用上。`] : []),
				`## 你给自己记的事\n${notes.length ? notes.map((m) => `- [${m.id}] ${m.content}`).join("\n") : "（没有）"}`,
			].join("\n\n");
		},
		brief: () => {
			const told = [
				...(recalled.length
					? [
							`## 想起来的事\n是以前随手记下的笔记，口气各不相同：「用户」说的就是ta，用你自己的话去理解，不照搬里面的说法。\n${recalled.map(line).join("\n")}`,
						]
					: []),
				...(worth
					? [
							`## 值得记下的事\n对方刚才的话里有值得长期记住的${KIND_WORD[worth.kind]}（重要度约 ${worth.importance}）。上面没有的话，用 remember 记下。`,
						]
					: []),
				...(shared
					? [
							"## 你们之间的新东西\nta刚才的话里有只属于你们俩的东西：梗、昵称或约定。上面没有的话，用 remember（about: us）记下。",
						]
					: []),
			].join("\n\n");
			recalled = [];
			worth = null;
			shared = false;
			return told;
		},
		them: async () => (await load()).profile,
	};
}
