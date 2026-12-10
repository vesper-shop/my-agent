import { describe, expect, it } from "vite-plus/test";
import { advanceAffect, appraise, effectiveHome, type OccEmotion } from "../affect";
import {
	generationPolicy,
	pace,
	segment,
	type ExpressionInput,
	type PaceInput,
} from "../expression";
import { ETA_H, ETA_V, experience, momentumMood } from "../reward";
import { actionTendency, cognitiveMode } from "../tendency";
import { deriveTraits } from "../traits";
import { newUserModel, perceive, predictBelief } from "../user";
import { appraisal, character } from "./fixture";

const traits = deriveTraits(character.ocean);
const MIN = 60_000;
const still = () => 0;
const calm = { mood: { ...traits.home }, emotions: [], momentum: { v: 0, h: 0 }, stress: 0 };

describe("mood momentum", () => {
	it("expectation", () => {
		let m = { v: 0, h: 0 };
		const deltas: number[] = [];
		for (let i = 0; i < 40; i++) {
			const r = experience(m, 0.5, { ...traits, moodBias: 0 });
			m = r.momentum;
			deltas.push(r.delta);
		}
		expect(deltas[0]).toBeCloseTo(0.5);
		expect(deltas.at(-1)).toBeLessThan(0.01);
		expect(ETA_V).toBe(0.1);
		expect(ETA_H).toBe(0.1);
	});

	it("momentum", () => {
		let m = { v: 0, h: 0 };
		for (let i = 0; i < 5; i++) m = experience(m, 0.8, traits).momentum;
		expect(momentumMood(m)).toBeGreaterThan(0.1);
		expect(effectiveHome(traits, m, 0).p).toBeGreaterThan(traits.home.p);
	});

	it("mood bias", () => {
		const good = experience({ v: 0, h: 1 }, 0.2, traits).delta;
		const bad = experience({ v: 0, h: -1 }, 0.2, traits).delta;
		expect(good).toBeGreaterThan(bad);
	});

	it("surprise", () => {
		const surprised = appraise(calm, traits, appraisal({ cause: "x", desirability: -0.9 }), 0);
		expect(surprised.mood.a).toBeGreaterThan(calm.mood.a);
	});
});

describe("allostatic load", () => {
	it("stress", () => {
		const tense = { ...calm, mood: { p: -0.8, a: 0.8, d: -0.5 } };
		const after = advanceAffect(tense, traits, 0, 60 * MIN, still, 0);
		expect(after.stress).toBeGreaterThan(0.2);
		const relaxed = advanceAffect(
			{ ...after, mood: { ...traits.home } },
			traits,
			0,
			90 * MIN,
			still,
			0,
		);
		expect(relaxed.stress).toBeLessThan(after.stress);
		expect(relaxed.stress).toBeGreaterThan(after.stress * 0.2);
		const hurt = (stress: number) =>
			appraise(
				{ ...calm, stress },
				traits,
				appraisal({ cause: "x", desirability: -0.5 }),
				0,
			).emotions.map((e) => e.intensity);
		expect(Math.max(...hurt(0.8))).toBeGreaterThan(Math.max(...hurt(0)));
	});

	it("reactive", () => {
		expect(cognitiveMode(0.2, 0.1)).toBe("reflective");
		expect(cognitiveMode(0.7, 0.1)).toBe("reactive");
		expect(cognitiveMode(0.2, 0.5)).toBe("reactive");
	});
});

describe("action tendencies", () => {
	const at = (kind: OccEmotion, intensity = 0.8) =>
		actionTendency([{ kind, intensity, cause: "x", at: 0, persistence: 1 }], traits)?.tendency;

	it("tendency", () => {
		expect(at("joy")).toBe("approach");
		expect(at("anger")).toBe("confront");
		expect(at("remorse")).toBe("repair");
		expect(at("shame")).toBe("withdraw");
		expect(at("joy", 0.1)).toBeUndefined();
	});
});

describe("user belief", () => {
	it("belief", () => {
		let model = newUserModel(0, "Asia/Shanghai");
		model = perceive(model, {
			need: null,
			risk: false,
			emotions: [{ label: "sadness", intensity: 0.8 }],
			cause: "x",
			at: 0,
		});
		expect(model.belief.pad.p).toBeLessThan(-0.4);
		const first = model.belief.variance;
		model = perceive(model, {
			need: null,
			risk: false,
			emotions: [{ label: "grief", intensity: 0.8 }],
			cause: "x",
			at: MIN,
		});
		expect(model.belief.variance).toBeLessThan(first);
		expect(predictBelief(model.belief, 24 * 60 * MIN).variance).toBeGreaterThan(
			model.belief.variance,
		);
	});

	it("faint cues", () => {
		const after = (intensity: number) =>
			perceive(newUserModel(0, "Asia/Shanghai"), {
				need: null,
				risk: false,
				emotions: [{ label: "joy", intensity }],
				cause: "x",
				at: 0,
			}).belief.pad.p;
		expect(after(0.9)).toBeGreaterThan(after(0.2));
	});
});

describe("generation policy (actuation)", () => {
	const base: ExpressionInput = {
		traits,
		openness: 0.7,
		extraversion: 0.4,
		alertness: "awake",
		tiredness: 10,
		arousal: 0,
		stress: 0,
		mode: "reflective",
		tendency: null,
		stage: "exploratory",
		stakes: false,
		crisis: false,
	};
	const policy = (over: Partial<ExpressionInput>) => generationPolicy({ ...base, ...over });

	it("inverted U", () => {
		const t = (arousal: number) => policy({ arousal }).temperature;
		expect(t(-0.1)).toBeLessThan(t(-0.9));
		expect(t(-0.1)).toBeLessThan(t(0.9));
		for (const a of [-1, 0, 1])
			for (const s of [0, 1]) {
				const value = policy({ arousal: a, stress: s }).temperature;
				expect(value).toBeGreaterThanOrEqual(0.5);
				expect(value).toBeLessThanOrEqual(1);
			}
	});

	it("length", () => {
		const len = (over: Partial<ExpressionInput>) => policy(over).length.max;
		expect(len({ tiredness: 70, alertness: "sleepy" })).toBeLessThan(len({}));
		expect(len({ tendency: "withdraw" })).toBeLessThan(len({ tendency: "approach" }));
		expect(len({ stage: "stable" })).toBeGreaterThan(len({ stage: "orientation" }));
		expect(policy({ alertness: "asleep" }).maxBubbles).toBe(1);
	});

	it("reasoning", () => {
		expect(policy({})).toMatchObject({ reasoning: "low", tier: "main" });
		expect(policy({ mode: "reactive" })).toMatchObject({ reasoning: "none" });
		expect(policy({ alertness: "sleepy", tiredness: 60 })).toMatchObject({
			reasoning: "none",
			tier: "fast",
		});
		expect(policy({ alertness: "sleepy", tiredness: 60, stakes: true })).toMatchObject({
			reasoning: "medium",
			tier: "main",
		});
	});

	it("token budget", () => {
		const p = policy({});
		expect(p.maxOutputTokens).toBeGreaterThan(p.maxBubbles * p.length.max);
	});

	it("crisis", () => {
		const p = policy({
			crisis: true,
			alertness: "asleep",
			tiredness: 80,
			arousal: 0.9,
			stress: 0.8,
		});
		expect(p.temperature).toBeLessThanOrEqual(0.7);
		expect(p).toMatchObject({ reasoning: "medium", tier: "main" });
		expect(p.maxBubbles).toBeGreaterThanOrEqual(2);
		expect(p.length.max).toBeGreaterThan(policy({ alertness: "asleep", tiredness: 80 }).length.max);
	});
});

describe("segment", () => {
	it("short", () => {
		expect(segment("在呢。", 20)).toEqual(["在呢"]);
	});

	it("sentences", () => {
		expect(segment("今天好累。不过见到你就好了！你呢？", 10)).toEqual([
			"今天好累",
			"不过见到你就好了！",
			"你呢？",
		]);
	});

	it("merges", () => {
		expect(segment("嗯。好。走吧", 20)).toEqual(["嗯。好。走吧"]);
	});

	it("keeps brackets whole", () => {
		expect(segment("今天吃了抹茶冰淇淋！(〃∀〃)？好吃（尾巴晃了晃。）", 20)).toEqual([
			"今天吃了抹茶冰淇淋！(〃∀〃)？",
			"好吃（尾巴晃了晃。）",
		]);
	});

	it("sticker stays", () => {
		expect(segment("太好了！\n:happy:", 20)).toEqual(["太好了！\n:happy:"]);
	});
});

describe("pace", () => {
	const at = (over: Partial<PaceInput>) =>
		pace({ alertness: "awake", opening: true, waitedMs: 0, chars: 10, gaussian: still, ...over });

	it("reply latency", () => {
		expect(at({}).thinkingMs).toBe(2500);
		expect(at({ alertness: "asleep" }).thinkingMs).toBe(30_000);
		expect(at({ waitedMs: 1000 }).thinkingMs).toBe(1500);
		expect(at({ waitedMs: 60_000 }).thinkingMs).toBe(0);
	});

	it("bubble gap", () => {
		expect(at({ opening: false }).thinkingMs).toBe(600);
	});

	it("typing", () => {
		expect(at({}).typingMs).toBe(6000);
		expect(at({ alertness: "asleep" }).typingMs).toBe(11_000);
		expect(at({ chars: 1 }).typingMs).toBe(1500);
		expect(at({ chars: 500 }).typingMs).toBe(60_000);
	});
});
