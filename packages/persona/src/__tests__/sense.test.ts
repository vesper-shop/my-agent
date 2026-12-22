import { describe, expect, expectTypeOf, it } from "vite-plus/test";
import { createPersona, type Snapshot } from "../index";
import type { Question, State } from "@my-agent/decide";
import type { Json } from "@my-agent/core";
import {
	fromAnswers,
	parsePerception,
	PERCEPTION,
	perceptionState,
	RISK_THRESHOLD,
	type Need,
} from "../sense";
import { character, shanghai, SOURCE } from "./fixture";
import { jev, type Reading } from "../testing";

describe("decision protocol", () => {
	const valid = jev({ emotion: { sadness: 0.8, love: 0.2 }, intensity: 3 });

	it("parses Jev answers", () => {
		const a = parsePerception(valid);
		expect(a.emotion.choice).toBe("sadness");
		expectTypeOf(a.need.choice).toEqualTypeOf<Need>();
		expectTypeOf(a.risk.noul).toEqualTypeOf<number>();
	});

	it("rejects malformed answers", () => {
		const { risk: _, ...missing } = valid;
		const { sadness: __, ...partial } = valid.emotion.probabilities;
		for (const raw of [
			missing,
			{ ...valid, risk: valid.intensity },
			{ ...valid, need: { ...valid.need, choice: "money" } },
			{ ...valid, intensity: { ...valid.intensity, score: 7 } },
			{ ...valid, forMe: { ...valid.forMe, confidence: 2 } },
			{ ...valid, emotion: { ...valid.emotion, probabilities: partial } },
		])
			expect(() => parsePerception(raw)).toThrow("Invalid decision answers");
	});

	it("limits", () => {
		const state = perceptionState(character, "在吗", ["a", "b", "c", "d", "e", "f", "g", "h"]);
		expect(state.recent).toHaveLength(6);
		for (const q of Object.values<Question>(PERCEPTION)) {
			if (q.type === "score") {
				expect(q.criteria.length).toBeGreaterThanOrEqual(2);
				expect(q.criteria.length).toBeLessThanOrEqual(10);
			}
			if (q.type === "choice") expect(Object.keys(q.criteria).length).toBeLessThanOrEqual(255);
		}
	});
});

describe("fromAnswers", () => {
	const read = (r: Reading, addressed = true) =>
		fromAnswers(parsePerception(jev(r)), "x", addressed, null);

	it("weights", () => {
		const { perception } = read({
			emotion: { sadness: 0.55, love: 0.35, gratitude: 0.08, joy: 0.02 },
			intensity: 4,
		});
		expect(perception).toHaveProperty("emotions", [
			{ label: "sadness", intensity: 1 },
			{ label: "love", intensity: 0.64 },
		]);
	});

	it("risk", () => {
		expect(read({ emotion: { sadness: 1 }, intensity: 3, risk: RISK_THRESHOLD }).risk).toBe(true);
		expect(read({ emotion: { sadness: 1 }, intensity: 3, risk: 0.1 }).risk).toBe(false);
	});

	it("reply", () => {
		const said = (reply: number, risk: number) =>
			read({ emotion: { neutral: 1 }, intensity: 0, reply, risk }).reply;
		expect(said(0.6, 0)).toBe(true);
		expect(said(0.23, 0)).toBe(true);
		expect(said(0.18, 0)).toBe(false);
		const joins = (reply: number) =>
			read({ emotion: { neutral: 1 }, intensity: 0, reply }, false).reply;
		expect(joins(0.5)).toBe(false);
		expect(joins(0.6)).toBe(true);
		expect(said(0.1, RISK_THRESHOLD)).toBe(true);
	});

	it("gesture", () => {
		const tapped = (gesture: Record<string, number>) =>
			read({ emotion: { joy: 1 }, intensity: 2, gesture }).gesture;
		expect(tapped({ party: 0.3, like: 0.25, heart: 0.15, none: 0.05 })).toBe("party");
		expect(tapped({ like: 0.54, none: 0.45 })).toBeNull();
		expect(tapped({ like: 0.8, none: 0.15 })).toBeNull();
		expect(tapped({ none: 1 })).toBeNull();
	});

	it("neutral message", () => {
		expect(read({ emotion: { neutral: 1 }, intensity: 0 }).appraisal).toBeNull();
	});

	it("novelty and relevance", () => {
		const appraisal = (novelty: number, relevance: number) =>
			read({ emotion: { neutral: 1 }, intensity: 0, novelty, relevance }).appraisal;
		expect(appraisal(4, 2)).toMatchObject({ novelty: 1, relevance: 0.5 });
		expect(appraisal(0, 0)).toMatchObject({ novelty: 0, relevance: 0 });
		expect(appraisal(1, 2)).toBeNull();
	});

	it("shrinks uncertain appraisals", () => {
		const sure = read({ emotion: { joy: 1 }, intensity: 3, forUser: 4 }).appraisal;
		const unsure = read({
			emotion: { joy: 1 },
			intensity: 3,
			forUser: [0.1, 0.1, 0.2, 0.2, 0.4],
		}).appraisal;
		expect(sure?.fortune?.desirability).toBe(1);
		expect(unsure?.fortune?.desirability).toBeCloseTo(0.35, 2);
	});

	it("prospect", () => {
		const hope = read({
			emotion: { optimism: 1 },
			intensity: 2,
			forMe: 4,
			prospect: "unconfirmed",
		}).appraisal;
		expect(hope).toMatchObject({ desirability: 1, prospect: "unconfirmed" });
		const theirs = read({
			emotion: { optimism: 1 },
			intensity: 2,
			forUser: 4,
			prospect: "unconfirmed",
		}).appraisal;
		expect(theirs).toMatchObject({ prospect: null });
	});
});

describe("persona with decide", () => {
	function setup(answers: Json) {
		let stored: Snapshot | null = null;
		const requests: State[] = [];
		const persona = createPersona({
			character: SOURCE,
			theirs: null,
			store: {
				load: async () => stored,
				save: async (s) => {
					stored = s;
				},
			},
			say: async () => {},
			room: () => "chat",
			clock: () => shanghai(21),
			random: () => 0.1,
			decide: async (state) => (requests.push(state), answers),
		});
		return { persona, requests };
	}

	it("perceives user messages", async () => {
		const { persona, requests } = setup(
			jev({
				emotion: { grief: 0.9, sadness: 0.1 },
				intensity: 4,
				need: "listen",
				forUser: 0,
				gesture: { hug: 0.95, none: 0.05 },
			}),
		);
		await persona.observe({ kind: "user", text: "外婆走了" });
		expect(
			await persona.perceive({
				text: "外婆走了",
				recent: ["今天去医院了"],
				addressed: true,
				from: null,
			}),
		).toEqual({ reply: true, risk: false, gesture: "hug" });
		expect(requests).toHaveLength(1);
		expect(requests).toMatchObject([{ message: "外婆走了", recent: ["今天去医院了"] }]);
		const { dynamic, policy } = await persona.turn();
		expect(dynamic).toContain("需要被倾听");
		expect(dynamic).toContain("心疼");
		expect(policy).toMatchObject({ reasoning: "medium" });
		expect(dynamic).not.toContain("notice");
	});

	it("crisis", async () => {
		const { persona } = setup(jev({ emotion: { sadness: 1 }, intensity: 4, risk: 0.6 }));
		await persona.observe({ kind: "user", text: "我不想活了" });
		await persona.perceive({ text: "我不想活了", recent: [], addressed: true, from: null });
		const zzz = persona.tools.find((t) => t.name === "zzz");
		await expect(zzz?.execute({ hours: 8 })).rejects.toThrow("not now");
		expect((await persona.turn()).dynamic).toContain("危险信号");
	});

	it("someone else", async () => {
		const { persona } = setup(
			jev({ emotion: { sadness: 1 }, intensity: 4, risk: 1, appeal: 4, forUser: 0 }),
		);
		await persona.perceive({ text: "Ann：好难过", recent: [], addressed: true, from: "Ann" });
		const { snapshot } = await persona.inspect();
		expect(snapshot.user).toMatchObject({ recent: [], riskAt: null });
		expect(snapshot.emotions.map((e) => e.cause)).toContain("「Ann：好难过」");
	});

	it("wake", async () => {
		const { persona, requests } = setup(jev({ emotion: { neutral: 1 }, intensity: 0 }));
		expect((await persona.turn()).stable).toContain("自动读出情绪");
		await persona.observe({ kind: "wake" });
		expect(requests).toHaveLength(0);
	});

	it("malformed", async () => {
		const { persona } = setup({
			...jev({ emotion: { joy: 1 }, intensity: 2 }),
			risk: { type: "noul", noul: 3 },
		});
		await persona.observe({ kind: "user", text: "嗨" });
		await expect(
			persona.perceive({ text: "嗨", recent: [], addressed: true, from: null }),
		).rejects.toThrow("Invalid decision answers");
		expect((await persona.inspect()).snapshot.user.lastMessageAt).toBe(shanghai(21));
		expect((await persona.turn()).dynamic).toContain("用 notice 记下");
	});
});
