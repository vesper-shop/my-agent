import type { Decide } from "@my-agent/decide";
import { describe, expect, it } from "vite-plus/test";
import type { Sql } from "@my-agent/core";
import { nodeSql, toolNamed } from "@my-agent/core/testing";
import { createMemory } from "../index";
import type { NewMemory, Nowledge, ThreadMessage } from "../nowledge";

const DAY = 86_400_000;

function fakeNowledge() {
	const added: NewMemory[] = [];
	const retired = new Map<string, string>();
	const threads = new Map<string, ThreadMessage[]>();
	const live = () =>
		added.map((m, i) => ({ ...m, id: String(i + 1) })).filter((m) => !retired.has(m.id));
	const nowledge: Nowledge = {
		search: async (query) =>
			live()
				.filter((m) => m.content.includes(query))
				.map((m) => ({ id: m.id, title: m.title, content: m.content })),
		labeled: async (label) =>
			label === "profile"
				? [{ id: "p", title: null, content: "对方住在诺丁汉" }]
				: live()
						.filter((m) => m.labels.includes(label))
						.map((m) => ({ id: m.id, title: m.title, content: m.content })),
		async add(memory) {
			added.push(memory);
		},
		async revise(id, title, content) {
			const memory = added[Number(id) - 1];
			if (memory) Object.assign(memory, { title, content });
		},
		async supersede(old, by) {
			retired.set(old, by);
		},
		async syncThread(id, _title, messages) {
			threads.set(id, messages);
		},
		readThread: async (id) => JSON.stringify(threads.get(id)),
	};
	return { nowledge, added, retired, threads };
}

function setup(sql: Sql, decide: Decide | null) {
	let now = Date.UTC(2026, 11, 1);
	const fake = fakeNowledge();
	const memory = createMemory({
		sql,
		nowledge: fake.nowledge,
		clock: () => now,
		timezone: "Asia/Shanghai",
		source: "test",
		decide,
	});
	const tool = (name: string) => toolNamed(memory.tools, name);
	return { memory, tool, ...fake, tick: (ms: number) => (now += ms) };
}

describe("memory", () => {
	it("memo expiry", async () => {
		const { memory, tool, tick } = setup(nodeSql(), null);
		expect(await tool("add_memory").execute({ content: "明早问问面试结果", ttl_hours: 12 })).toBe(
			"memo 1 saved",
		);
		expect(await memory.prompt()).toContain("[1] 明早问问面试结果");
		expect(await memory.prompt()).toContain("- 对方住在诺丁汉");
		tick(13 * 3_600_000);
		expect(await memory.prompt()).not.toContain("面试");
		await expect(
			tool("add_memory").execute({ content: "x".repeat(151), ttl_hours: 1 }),
		).rejects.toThrow("Invalid add_memory");
	});

	it("cued recall", async () => {
		const { memory, tool } = setup(nodeSql(), null);
		await tool("remember").execute({
			content: "对方的猫叫豆豆",
			about: "them",
			kind: "fact",
			importance: 0.6,
		});
		await memory.recall("豆豆");
		expect(memory.brief()).toContain("对方的猫叫豆豆 [1]");
		expect(memory.brief()).toBe("");
		await memory.recall("面试");
		expect(memory.brief()).not.toContain("豆豆");
		expect(await memory.prompt()).not.toContain("想起来");
	});

	it("worth remembering", async () => {
		const worth = (lasting: number, kind: string, score: number, shared: number) => ({
			shared: { type: "noul", noul: shared },
			lasting: { type: "noul", noul: lasting },
			kind: {
				type: "choice",
				choice: kind,
				probabilities: { fact: 0, preference: 0, event: 0, plan: 0, [kind]: 1 },
				confidence: 1,
			},
			importance: { type: "score", score, probabilities: {}, confidence: 1 },
		});
		const answers = [worth(0.76, "preference", 2.98, 0.1), worth(0.1, "fact", 0, 0.8)];
		const said: string[] = [];
		const decide: Decide = async (state) => {
			said.push(JSON.stringify(state));
			const next = answers.shift();
			if (!next) throw new Error("Jev is down");
			return next;
		};
		const { memory } = setup(nodeSql(), decide);
		await memory.weigh("我对咖啡因敏感");
		expect(said).toEqual([JSON.stringify({ said: "我对咖啡因敏感" })]);
		const told = memory.brief();
		expect(told).toContain("值得长期记住的对方的喜好（重要度约 0.7）");
		expect(told).not.toContain("about: us");
		await memory.weigh("哈哈");
		const shared = memory.brief();
		expect(shared).not.toContain("值得记下");
		expect(shared).toContain("用 remember（about: us）记下");
		await expect(memory.weigh("嗯")).rejects.toThrow("Jev is down");
		expect(memory.brief()).toBe("");
		expect(await memory.prompt()).not.toContain("值得记下");
	});

	it("log", () => {
		const { memory } = setup(nodeSql(), null);
		expect(memory.log({ id: "telegram:1", role: "user", from: null, text: "在吗", at: 1 })).toBe(
			true,
		);
		expect(memory.log({ id: "telegram:1", role: "user", from: null, text: "在吗", at: 1 })).toBe(
			false,
		);
		memory.log({ id: "a", role: "assistant", from: null, text: "在", at: 2 });
		memory.log({ id: "telegram:2", role: "user", from: null, text: "晚安", at: 3 });
		memory.log({ id: "telegram:3", role: "user", from: "小林", text: "小林：好累", at: 4 });
		expect(memory.recent(5)).toEqual(["在吗", "晚安"]);
	});

	it("nightly diary", async () => {
		const { memory, tool, added, threads } = setup(nodeSql(), null);
		memory.log({
			id: "telegram:1",
			role: "user",
			from: null,
			text: "晚安",
			at: Date.UTC(2026, 10, 30),
		});
		expect(await memory.nightly()).toContain("2026-11-30");
		expect(threads.get("test-2026-11-30")).toHaveLength(1);
		expect(await tool("read_thread").execute({ day: "2026-11-30" })).toContain("晚安");
		await tool("write_diary").execute({
			day: "2026-11-30",
			text: "今天他说了晚安。",
			importance: 0.4,
		});
		expect(await memory.nightly()).toBeNull();
		expect(added[0]).toMatchObject({ labels: ["diary"], eventStart: "2026-11-30" });
	});

	it("reminisce", async () => {
		const { memory, tool, tick } = setup(nodeSql(), null);
		expect(memory.reminisce()).toBeNull();
		for (const day of ["2026-11-24", "2026-11-28"])
			await tool("write_diary").execute({ day, text: `${day} 的事`, importance: 0.5 });
		expect(memory.reminisce()).toEqual({ day: "2026-11-24", text: "2026-11-24 的事", ago: 7 });
		tick(DAY);
		expect(memory.reminisce()).toEqual({ day: "2026-11-24", text: "2026-11-24 的事", ago: 8 });
		tick(DAY * 3);
		expect(memory.reminisce()).toEqual({ day: "2026-11-28", text: "2026-11-28 的事", ago: 7 });
	});

	it("delete memo", async () => {
		const { memory, tool } = setup(nodeSql(), null);
		await tool("add_memory").execute({ content: "买猫粮", ttl_hours: 24 });
		expect(await tool("delete_memory").execute({ id: 1 })).toBe("memo 1 deleted");
		expect(await memory.prompt()).toContain("（没有）");
	});

	it("spoke", () => {
		const { memory } = setup(nodeSql(), null);
		memory.log({ id: "u", role: "user", from: null, text: "在吗", at: 100 });
		expect(memory.spoke(0)).toBe(false);
		memory.log({ id: "a", role: "assistant", from: null, text: "在", at: 200 });
		expect(memory.spoke(150)).toBe(true);
		expect(memory.spoke(201)).toBe(false);
	});

	it("about self and us", async () => {
		const { memory, tool, added } = setup(nodeSql(), null);
		expect(await memory.prompt()).not.toContain("关于自己");
		await tool("remember").execute({
			content: "我不喝咖啡，只喝抹茶拿铁",
			about: "self",
			kind: "preference",
			importance: 0.5,
		});
		await tool("remember").execute({
			content: "他叫我小猫头鹰",
			about: "us",
			kind: "fact",
			importance: 0.6,
		});
		expect(added.map((m) => m.labels)).toEqual([["self"], ["us"]]);
		const prompt = await memory.prompt();
		expect(prompt).toContain("## 你说过的关于自己的事\n- 我不喝咖啡，只喝抹茶拿铁\n前后要一致");
		expect(prompt).toContain("## 你们之间的\n- 他叫我小猫头鹰");
	});

	it("recall tool", async () => {
		const { tool } = setup(nodeSql(), null);
		expect(await tool("recall").execute({ query: "猫" })).toBe("nothing found");
		await tool("remember").execute({
			content: "对方的猫叫豆豆",
			about: "them",
			kind: "fact",
			importance: 0.6,
		});
		expect(await tool("recall").execute({ query: "猫" })).toBe("- 2026-12-01：对方的猫叫豆豆 [1]");
	});

	it("dream", async () => {
		const { memory, tool, retired, tick } = setup(nodeSql(), null);
		memory.log({
			id: "telegram:1",
			role: "user",
			from: null,
			text: "我换工作了",
			at: Date.UTC(2026, 10, 30),
		});
		const night = await memory.nightly();
		expect(night).toContain("review_memories");
		expect(night).toContain("不要猜");
		for (const content of ["我们约好每周五视频", "每周五晚上我们视频"])
			await tool("remember").execute({ content, about: "us", kind: "plan", importance: 0.6 });
		expect(await tool("review_memories").execute({ about: "us" })).toBe(
			"- 2026-12-01：我们约好每周五视频 [1]\n- 2026-12-01：每周五晚上我们视频 [2]",
		);
		expect(await tool("review_memories").execute({ about: "them" })).toBe("- 对方住在诺丁汉 [p]");
		expect(await tool("review_memories").execute({ about: "self" })).toBe("nothing found");
		expect(await memory.prompt()).toContain("- 每周五晚上我们视频");
		tick(DAY);
		expect(
			await tool("revise_memory").execute({ id: "1", content: "我们约好每周五晚上视频" }),
		).toBe("memory 1 revised");
		expect(await tool("review_memories").execute({ about: "us" })).toContain(
			"- 2026-12-02：我们约好每周五晚上视频 [1]",
		);
		expect(await tool("retire_memory").execute({ id: "2", by: "1", reason: "重复" })).toBe(
			"memory 2 folded into 1",
		);
		expect(await tool("retire_memory").execute({ id: "1", by: "1", reason: "x" })).toBe(
			"a memory cannot replace itself",
		);
		expect(retired).toEqual(new Map([["2", "1"]]));
		const prompt = await memory.prompt();
		expect(prompt).toContain("## 你们之间的\n- 我们约好每周五晚上视频\n");
		expect(prompt).not.toContain("每周五晚上我们视频");
	});

	it("week", async () => {
		const { memory, tool, added, tick } = setup(nodeSql(), null);
		for (const day of ["2026-11-23", "2026-11-29"])
			await tool("write_diary").execute({ day, text: `${day} 的事`, importance: 0.5 });
		tick(-DAY);
		expect(await memory.nightly()).toBeNull();
		tick(DAY);
		const night = await memory.nightly();
		expect(night).toContain("2026-11-23 到 2026-11-29");
		expect(night).toContain("2026-11-29：2026-11-29 的事");
		expect(night).not.toContain("review_memories");
		expect(
			await tool("write_week").execute({
				start: "2026-11-23",
				text: "这周很安静。",
				importance: 0.5,
			}),
		).toBe("week of 2026-11-23 saved");
		expect(added.at(-1)).toMatchObject({ labels: ["week"], eventStart: "2026-11-23" });
		expect(await memory.nightly()).toBeNull();
	});
});
