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
			"done",
		]);
		expect(persona.tools.filter((t) => t.ends).map((t) => t.name)).toEqual(["zzz", "done"]);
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
		const first = setup(shanghai(2));
		await first.tool("zzz").execute({ hours: 2 });
		const again = createPersona({
			...first.options,
			store: { load: async () => first.stored(), save: async () => {} },
		});
		expect((await again.inspect()).alertness).toBe("asleep");
		const { dynamic } = await again.turn();
		expect(dynamic).toContain("## 这会儿的你（困）\n- 一两个字。");
	});

	it("moved timezone", async () => {
		const first = setup(shanghai(2));
		await first.persona.observe({ kind: "user", text: "在吗" });
		const again = createPersona({
			...first.options,
			theirs: "Europe/London",
			store: { load: async () => first.stored(), save: async () => {} },
		});
		expect((await again.inspect()).snapshot.user.zone).toBe("Europe/London");
	});

	it("proactive", async () => {
		const { persona, tool, tick } = setup(shanghai(10));
		await persona.inspect();
		tick(8 * 3_600_000);
		const beat = await persona.heartbeat(false);
		expect(beat).toMatchObject({ act: true });
		await persona.observe({ kind: "wake" });
		await tool("send").execute({ text: "在忙吗", to: null });
		await tool("send").execute({ text: "我刚到家", to: null });
		await persona.observe({ kind: "rest" });
		expect((await persona.inspect()).snapshot.ledger.sentToday).toBe(1);
		expect(await persona.heartbeat(false)).toEqual({
			act: false,
			reason: "last proactive message is unanswered",
		});
		await persona.observe({ kind: "user", text: "回来啦" });
		expect((await persona.inspect()).snapshot.ledger.awaitingReply).toBe(false);
	});

	it("passed urge", async () => {
		const { persona, tick } = setup(shanghai(10));
		let opened = 0;
		for (let i = 0; i < 48; i++) {
			tick(15 * 60_000);
			if ((await persona.heartbeat(false)).act) opened++;
			await persona.observe({ kind: "wake" });
			await persona.observe({ kind: "rest" });
		}
		expect(opened).toBeGreaterThan(0);
		expect(opened).toBeLessThanOrEqual(4);
	});

	it("expression eases", async () => {
		const { persona, tool, stored } = setup();
		await persona.inspect();
		await tool("send").execute({ text: "刚到家", to: null });
		expect(stored()?.drives.expression).toBeLessThan(0.2);
	});

	it("running turn", async () => {
		const { persona, tool, tick } = setup(shanghai(10));
		await persona.inspect();
		tick(8 * 3_600_000);
		await tool("send").execute({ text: "嗯", to: null });
		await persona.heartbeat(false);
		expect((await persona.inspect()).snapshot.turn.bubbles).toBe(1);
	});

	it("care outlasts a calmer line", async () => {
		const { persona, tool } = setup();
		const need = { need: null, risk: false };
		await tool("notice").execute({
			...need,
			emotions: [{ label: "nervousness", intensity: 0.9 }],
			cause: "明天答辩",
		});
		await tool("notice").execute({
			...need,
			emotions: [{ label: "joy", intensity: 1 }],
			cause: "吃到好吃的",
		});
		expect((await persona.turn()).policy.reasoning).toBe("medium");
	});

	it("check-in waits to be said", async () => {
		const { persona, tool, tick } = setup();
		await persona.observe({ kind: "user", text: "不想活了" });
		await tool("notice").execute({
			emotions: [{ label: "grief", intensity: 0.9 }],
			need: null,
			cause: "不想活了",
			risk: true,
		});
		tick(3 * 3_600_000);
		expect(await persona.heartbeat(false)).toMatchObject({ act: true, safety: true });
		await persona.observe({ kind: "wake" });
		await persona.observe({ kind: "rest" });
		tick(900_000);
		expect(await persona.heartbeat(false)).toMatchObject({ act: true, safety: true });
		await persona.observe({ kind: "wake" });
		expect(await tool("send").execute({ text: "你还好吗", to: null })).toBe("sent");
		tick(900_000);
		expect(await persona.heartbeat(false)).toMatchObject({ act: false });
	});

	it("silent turn", async () => {
		const { persona, tool, tick } = setup(shanghai(10));
		await persona.inspect();
		tick(8 * 3_600_000);
		expect(await persona.heartbeat(false)).toMatchObject({ act: true });
		await persona.observe({ kind: "wake" });
		await persona.observe({ kind: "rest" });
		await persona.observe({ kind: "wake" });
		await tool("send").execute({ text: "有封邮件", to: null });
		expect((await persona.inspect()).snapshot.ledger).toMatchObject({
			sentToday: 0,
			awaitingReply: false,
		});
	});

	it("plain reply", async () => {
		const { persona, tool, tick } = setup(shanghai(10));
		await persona.inspect();
		tick(8 * 3_600_000);
		await persona.heartbeat(false);
		await persona.observe({ kind: "user", text: "在吗" });
		await persona.observe({ kind: "wake" });
		await tool("send").execute({ text: "在", to: null });
		expect((await persona.inspect()).snapshot.ledger.awaitingReply).toBe(false);
	});

	it("reaches out at hours they never write", async () => {
		const { persona, tick } = setup(shanghai(10));
		for (let i = 0; i < 25; i++) {
			await persona.observe({ kind: "user", text: "在吗" });
			tick(60_000);
		}
		tick(8 * 3_600_000);
		expect(await persona.heartbeat(false)).toMatchObject({
			act: true,
			prompt: expect.stringContaining("今天在忙的事"),
		});
	});

	it("reaches out when low", async () => {
		const { persona, tool, tick } = setup(shanghai(10));
		await persona.inspect();
		tick(8 * 3_600_000);
		for (const cause of ["猫粮洒了一地", "画稿没保存", "雨把鞋淋透了"])
			await tool("appraise").execute({ cause, desirability: -1, relevance: 1 });
		tick(10 * 60_000);
		expect(await persona.heartbeat(false)).toMatchObject({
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
		expect(await tool("send").execute({ text: "然后", to: null })).toContain("limit");
		await persona.observe({ kind: "wake" });
		expect(await tool("send").execute({ text: "然后", to: null })).toBe("sent");
	});

	it("appraisal limit", async () => {
		const { tool } = setup();
		for (let i = 0; i < 3; i++)
			await tool("appraise").execute({ cause: `好事${i}`, desirability: 0.9 });
		expect(await tool("appraise").execute({ cause: "又一件", desirability: 0.9 })).toBe(
			"no emotion",
		);
	});

	it("zzz only when sleepy", async () => {
		const { persona, tool } = setup();
		await expect(tool("zzz").execute({ hours: 2 })).rejects.toThrow("not sleepy");
		expect((await persona.inspect()).alertness).not.toBe("asleep");
	});

	it("stakes", async () => {
		const { persona, tool } = setup(shanghai(2));
		await tool("zzz").execute({ hours: 2 });
		expect((await persona.turn()).policy).toMatchObject({
			reasoning: "none",
			maxBubbles: 1,
		});
		await tool("notice").execute({
			emotions: [{ label: "grief", intensity: 0.9 }],
			need: "陪伴",
			cause: "外婆住院",
			risk: false,
		});
		expect((await persona.turn()).policy).toMatchObject({ reasoning: "medium" });
	});
});
