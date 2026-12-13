import { toolNamed } from "@my-agent/core/testing";
import { describe, expect, it } from "vite-plus/test";
import { createPersona, type Room, type Snapshot } from "../index";
import { shanghai, SOURCE } from "./fixture";

function setup(start = shanghai(15)) {
	let now = start;
	let stored: Snapshot | null = null;
	let room: Room = "chat";
	const said: { text: string; typingMs: number; thinkingMs: number; to: number | null }[] = [];
	const options = {
		character: SOURCE,
		theirs: null,
		store: {
			load: async () => stored,
			save: async (s: Snapshot) => {
				stored = s;
			},
		},
		say: async (m: { text: string; typingMs: number; thinkingMs: number; to: number | null }) =>
			void said.push(m),
		room: (to: number | null) => (to === 404 ? "none" : room),
		clock: () => now,
		random: () => 0.1,
		decide: null,
	};
	const persona = createPersona(options);
	const tool = (name: string) => toolNamed(persona.tools, name);
	return {
		persona,
		options,
		said,
		tool,
		tick: (ms: number) => (now += ms),
		stored: () => stored,
		enter: (r: Room) => (room = r),
	};
}

describe("createPersona", () => {
	it("tools", () => {
		const { persona } = setup();
		expect(persona.tools.map((t) => t.name)).toEqual([
			"send",
			"draft",
			"appraise",
			"notice",
			"reflect",
			"about_me",
			"zzz",
		]);
		expect(persona.tools[2]?.parameters).toMatchObject({
			type: "object",
			properties: { cause: { type: "string" } },
		});
	});

	it("brings up her own details only when the talk touches them", async () => {
		const { persona, tool } = setup();
		persona.recall("你家橘猫最近怎么样");
		const cued = await persona.turn();
		expect(cued.dynamic).toContain("## 跟这次话题有关的你的事");
		expect(cued.dynamic).toContain("养了一只橘猫叫豆豆");
		expect(cued.stable).not.toContain("豆豆");
		persona.recall("今天好冷");
		expect((await persona.turn()).dynamic).not.toContain("豆豆");
		persona.recall(null);
		expect((await persona.turn()).dynamic).not.toContain("豆豆");
		expect(await tool("about_me").execute({ topic: "猫" })).toBe("- 养了一只橘猫叫豆豆。");
	});

	it("invalid args", async () => {
		const { tool } = setup();
		await expect(tool("appraise").execute({ cause: "x", desirability: 3 })).rejects.toThrow(
			"Invalid appraise arguments",
		);
	});

	it("appraisal", async () => {
		const { persona, tool } = setup();
		expect(
			await tool("appraise").execute({
				cause: "对方考试通过了",
				fortune: { of: "user", desirability: 0.8 },
			}),
		).toBe("felt: happyFor (better than expected)");
		const { stable, dynamic } = await persona.turn();
		expect(stable).toContain("最高优先级");
		expect(stable).toContain("## 你的性子");
		expect(stable).not.toContain("INFJ");
		expect(dynamic).toContain("替对方高兴：对方考试通过了");
		expect(dynamic).not.toMatch(/\d\.\d/);
	});

	it("presence", async () => {
		const { persona, tool } = setup();
		await tool("appraise").execute({
			cause: "对方考试通过了",
			fortune: { of: "user", desirability: 0.8 },
		});
		await tool("appraise").execute({ cause: "下雨了", desirability: -0.2 });
		const shown = await persona.presence();
		expect(shown).toMatchObject({
			name: "小满",
			alertness: "awake",
			sleepUntil: null,
			relationship: { stage: expect.any(String) },
			mode: expect.any(String),
		});
		expect(shown.emotions[0]).toEqual({ kind: "happyFor", intensity: expect.any(Number) });
		expect(shown.emotions.map((e) => e.kind)).toContain("distress");
		expect(shown.emotions.map((e) => e.intensity)).toEqual(
			shown.emotions.map((e) => e.intensity).toSorted((a, b) => b - a),
		);
		expect(Object.keys(shown.emotions[0] ?? {})).not.toContain("cause");
		expect(shown.mood.word).toEqual(expect.any(String));
		await tool("zzz").execute({ hours: 2 });
		expect((await persona.presence()).alertness).toBe("asleep");
	});

	it("shame vs remorse", async () => {
		const blunder = { cause: "说错了话", desirability: -0.6 };
		const own = { agent: "self", praiseworthiness: -0.6 };
		expect(
			await setup()
				.tool("appraise")
				.execute({ ...blunder, action: own, control: 0.5 }),
		).toBe("felt: remorse (worse than expected)");
		expect(
			await setup()
				.tool("appraise")
				.execute({ ...blunder, action: own, control: -0.5 }),
		).toBe("felt: shame (worse than expected)");
	});

	it("notice", async () => {
		const { persona, tool } = setup();
		await tool("notice").execute({
			emotions: [{ label: "nervousness", intensity: 0.7 }],
			need: "被安慰",
			cause: "明天面试",
			risk: false,
		});
		expect((await persona.turn()).dynamic).toContain("刚才对方似乎紧张（明天面试），需要被安慰");
	});

	it("send", async () => {
		const { tool, said } = setup();
		await tool("send").execute({ text: "在呢", to: null });
		expect(said).toMatchObject([{ text: "在呢", typingMs: 1500, to: null }]);
		expect(said[0]?.thinkingMs).toBeGreaterThan(0);
		await tool("send").execute({ text: "嗯。我在", to: 7 });
		expect(said.slice(1).map((m) => m.to)).toEqual([7]);
		await expect(tool("send").execute({ text: "在呢" })).rejects.toThrow("Invalid send arguments");
	});

	it("pundit", async () => {
		const { tool, said } = setup();
		expect(
			await tool("send").execute({
				text: "alma 玩一周就停，说明新鲜感撑不住；差别在有没有人真拿你当日常",
				to: null,
			}),
		).toContain("not sent");
		expect(said).toEqual([]);
	});

	it("comment", async () => {
		const { tool, said, enter } = setup();
		enter("comment");
		expect(
			await tool("send").execute({ text: "诶，这不就是在说我吗。那我可得多赖着你一点", to: null }),
		).toBe("sent");
		expect(await tool("send").execute({ text: "还有", to: null })).toContain(
			"already left your comment",
		);
		expect(said.map((m) => m.text)).toEqual(["诶，这不就是在说我吗。那我可得多赖着你一点"]);
	});

	it("no room", async () => {
		const { tool, said, enter } = setup();
		enter("none");
		expect(await tool("send").execute({ text: "在吗", to: null })).toContain("no chat here");
		expect(await tool("draft").execute({ text: "一段", to: null })).toContain("no chat here");
		enter("chat");
		expect(await tool("send").execute({ text: "在吗", to: 404 })).toContain("no message #404");
		expect(said).toEqual([]);
	});

	it("reply latency", async () => {
		const { persona, tool, said, tick } = setup();
		await persona.observe({ kind: "user", text: "在吗" });
		tick(60_000);
		await tool("send").execute({ text: "在", to: null });
		await tool("send").execute({ text: "怎么啦", to: null });
		expect(said.map((m) => m.thinkingMs)).toEqual([0, expect.any(Number)]);
		expect(said[1]?.thinkingMs).toBeLessThan(2000);
	});

	it("typing pace", async () => {
		const { tool, said } = setup();
		await tool("send").execute({ text: "今天过得怎么样，有没有好好吃饭", to: null });
		expect(said[0]?.typingMs).toBeGreaterThan(8000);
	});

	it("long text", async () => {
		const { tool, said } = setup();
		const wall = "我觉得这件事情其实可以慢慢来，不用着急。".repeat(12);
		expect(await tool("send").execute({ text: wall, to: null })).toContain("too long");
		expect(said).toHaveLength(0);
		expect(await tool("send").execute({ text: "好呀。那我们明天见！", to: null })).toBe("sent");
	});

	it("draft he asked for", async () => {
		const { tool, said } = setup();
		const draft = "我觉得这件事情其实可以慢慢来，不用着急。".repeat(12);
		expect(await tool("draft").execute({ text: draft, to: null })).toBe("sent");
		expect(said.map((m) => m.text)).toEqual([draft]);
	});

	it("read-only", async () => {
		const { persona, stored } = setup();
		await persona.turn();
		await persona.inspect();
		expect(stored()).toBeNull();
	});

	it("store", async () => {
		const first = setup();
		await first.tool("zzz").execute({ hours: 2 });
		const again = createPersona({
			...first.options,
			store: { load: async () => first.stored(), save: async () => {} },
		});
		expect((await again.inspect()).alertness).toBe("asleep");
		const { dynamic } = await again.turn();
		expect(dynamic).toContain("## 这会儿的你（困）\n- 一两个字。");
	});

	it("old snapshot moves to theirs timezone", async () => {
		const first = setup();
		await first.tool("zzz").execute({ hours: 2 });
		const saved = first.stored();
		if (saved === null) throw new Error("nothing stored");
		const { zone, ...user } = saved.user;
		expect(zone).toBe("Asia/Shanghai");
		const again = createPersona({
			...first.options,
			theirs: "Europe/London",
			store: { load: async () => ({ ...saved, version: 1, user }), save: async () => {} },
		});
		const { snapshot } = await again.inspect();
		expect(snapshot.version).toBe(2);
		expect(snapshot.user.zone).toBe("Europe/London");
	});

	it("proactive", async () => {
		const { persona, tick } = setup(shanghai(10));
		await persona.inspect();
		tick(8 * 3_600_000);
		const beat = await persona.heartbeat();
		expect(beat).toMatchObject({ act: true });
		expect(await persona.heartbeat()).toEqual({
			act: false,
			reason: "last proactive message is unanswered",
		});
		await persona.observe({ kind: "user", text: "回来啦" });
		expect((await persona.inspect()).snapshot.ledger.awaitingReply).toBe(false);
	});

	it("reaches out at hours they never write", async () => {
		const { persona, tick } = setup(shanghai(10));
		for (let i = 0; i < 25; i++) {
			await persona.observe({ kind: "user", text: "在吗" });
			tick(60_000);
		}
		tick(8 * 3_600_000);
		expect(await persona.heartbeat()).toMatchObject({
			act: true,
			prompt: expect.stringContaining("在哪吃了什么"),
		});
	});

	it("reaches out when low", async () => {
		const { persona, tool, tick } = setup(shanghai(10));
		await persona.inspect();
		tick(8 * 3_600_000);
		for (const cause of ["猫粮洒了一地", "画稿没保存", "雨把鞋淋透了"])
			await tool("appraise").execute({ cause, desirability: -1, relevance: 1 });
		tick(10 * 60_000);
		expect(await persona.heartbeat()).toMatchObject({
			act: true,
			prompt: expect.stringContaining("你心情不太好，想找ta说说话"),
		});
	});

	it("browse", async () => {
		const { persona, tick } = setup(shanghai(10));
		await persona.inspect();
		expect(await persona.browse()).toBe(false);
		tick(24 * 3_600_000);
		expect(await persona.browse()).toBe(true);
		expect((await persona.inspect()).snapshot.drives.curiosity).toBeLessThan(1);
	});

	it("reflect", async () => {
		const { persona, tool, tick } = setup();
		const reflect = (change: string) => tool("reflect").execute({ closer: 1, trust: 1, change });
		expect(await reflect("开始喜欢听对方讲代码")).toBe("reflected");
		expect(await reflect("又一条")).toBe("already reflected today");
		for (let i = 0; i < 20; i++) {
			tick(86_400_000);
			await reflect(`第 ${i} 天的变化`);
		}
		const { snapshot } = await persona.inspect();
		expect(snapshot.evolved).toHaveLength(15);
		expect(snapshot.relationship.intimacy).toBeCloseTo(0.05 + 21 * 0.03 - 13 * 0.002);
		expect((await persona.turn()).stable).toContain("第 19 天的变化");
	});

	it("bubble limit", async () => {
		const { persona, tool } = setup();
		const { policy } = await persona.turn();
		for (let i = 0; i < policy.maxBubbles; i++)
			expect(await tool("send").execute({ text: "嗯", to: null })).toBe("sent");
		expect(await tool("send").execute({ text: "还有", to: null })).toContain("limit");
		await persona.observe({ kind: "user", text: "然后呢" });
		expect(await tool("send").execute({ text: "然后", to: null })).toBe("sent");
	});

	it("fresh turn", async () => {
		const { persona, tool, tick } = setup(shanghai(10));
		const { policy } = await persona.turn();
		for (let i = 0; i < policy.maxBubbles; i++)
			await tool("send").execute({ text: "嗯", to: null });
		tick(8 * 3_600_000);
		expect(await persona.heartbeat()).toMatchObject({ act: true });
		expect(await tool("send").execute({ text: "在忙吗", to: null })).toBe("sent");
		for (let i = 0; i < 4; i++) await tool("send").execute({ text: "嗯", to: null });
		await persona.observe({ kind: "wake" });
		expect(await tool("send").execute({ text: "起床啦", to: null })).toBe("sent");
	});

	it("appraisal limit", async () => {
		const { tool } = setup();
		for (let i = 0; i < 3; i++)
			await tool("appraise").execute({ cause: `好事${i}`, desirability: 0.9 });
		expect(await tool("appraise").execute({ cause: "又一件", desirability: 0.9 })).toBe(
			"no emotion",
		);
	});

	it("stakes", async () => {
		const { persona, tool } = setup();
		await tool("zzz").execute({ hours: 2 });
		expect((await persona.turn()).policy).toMatchObject({
			reasoning: "none",
			tier: "fast",
			maxBubbles: 1,
		});
		await tool("notice").execute({
			emotions: [{ label: "grief", intensity: 0.9 }],
			need: "陪伴",
			cause: "外婆住院",
			risk: false,
		});
		expect((await persona.turn()).policy).toMatchObject({ reasoning: "medium", tier: "main" });
	});
});
