import { describe, expect, it } from "vite-plus/test";
import {
	advanceAffect,
	appraise,
	emotionsFrom,
	moodOctant,
	type Appraisal,
	type OccEmotion,
} from "../affect";
import { deriveTraits } from "../traits";
import { appraisal, character } from "./fixture";

const traits = deriveTraits(character.ocean);
const together = () => 0;
const still = () => 0;
const MIN = 60_000;
const kinds = (a: Partial<Appraisal>) =>
	emotionsFrom(appraisal(appraisal({ cause: "x", ...a }))).map((e) => e.kind);

describe("emotionsFrom", () => {
	it.each([
		[{ desirability: 0.6 }, ["joy"]],
		[{ desirability: -0.6 }, ["distress"]],
		[{ desirability: 0.6, prospect: "unconfirmed" }, ["hope"]],
		[{ desirability: -0.6, prospect: "unconfirmed" }, ["fear"]],
		[{ desirability: 0.6, prospect: "confirmed" }, ["satisfaction"]],
		[{ desirability: -0.6, prospect: "confirmed" }, ["fearsConfirmed"]],
		[{ desirability: 0.6, prospect: "disconfirmed" }, ["disappointment"]],
		[{ desirability: -0.6, prospect: "disconfirmed" }, ["relief"]],
		[{ fortune: { of: "user", desirability: 0.5 } }, ["happyFor"]],
		[{ fortune: { of: "user", desirability: -0.5 } }, ["pity"]],
		[{ fortune: { of: "disliked", desirability: 0.5 } }, ["resentment"]],
		[{ fortune: { of: "disliked", desirability: -0.5 } }, ["gloating"]],
		[{ action: { agent: "self", praiseworthiness: 0.5 } }, ["pride"]],
		[{ action: { agent: "self", praiseworthiness: -0.5 } }, ["shame"]],
		[{ action: { agent: "user", praiseworthiness: 0.5 } }, ["admiration"]],
		[{ action: { agent: "user", praiseworthiness: -0.5 } }, ["reproach"]],
		[{ action: { agent: "self", praiseworthiness: 0.5 }, desirability: 0.5 }, ["gratification"]],
		[{ action: { agent: "self", praiseworthiness: -0.5 }, desirability: -0.5 }, ["remorse"]],
		[{ action: { agent: "user", praiseworthiness: 0.5 }, desirability: 0.5 }, ["gratitude"]],
		[{ action: { agent: "user", praiseworthiness: -0.5 }, desirability: -0.5 }, ["anger"]],
		[{ appealingness: 0.5 }, ["liking"]],
		[{ appealingness: 0.9 }, ["love"]],
		[{ appealingness: -0.5 }, ["disliking"]],
		[{ appealingness: -0.9 }, ["hate"]],
	] satisfies [Partial<Appraisal>, OccEmotion[]][])("%j → %j", (appraisal, expected) => {
		expect(kinds(appraisal)).toEqual(expected);
	});

	it("ignores negligible values", () => {
		expect(kinds({ desirability: 0.01 })).toEqual([]);
	});
});

describe("affect dynamics", () => {
	const calm = { momentum: { v: 0, h: 0 }, stress: 0 };
	const home = { mood: { ...traits.home }, emotions: [], ...calm };

	it("intensity bias", () => {
		const sad = appraise(home, traits, appraisal({ cause: "x", desirability: -0.5 }), 0);
		expect(sad.emotions[0]?.intensity).toBeCloseTo(0.5 * traits.negativeGain);
	});

	it("mood pull", () => {
		const scared = appraise(
			home,
			traits,
			appraisal({ cause: "x", desirability: -1, prospect: "unconfirmed" }),
			0,
		);
		const during = advanceAffect(scared, traits, 0, 10 * MIN, still, 0, together);
		expect(during.mood.p).toBeLessThan(traits.home.p - 0.2);
		expect(moodOctant(during.mood).word).toBe("anxious");
		const later = advanceAffect(during, traits, 10 * MIN, 24 * 60 * MIN, still, 0, together);
		expect(later.emotions).toHaveLength(0);
		expect(Math.abs(later.mood.p - traits.home.p)).toBeLessThan(0.1);
	});

	it("half-life", () => {
		const away = {
			mood: { p: traits.home.p - 0.4, a: traits.home.a, d: traits.home.d },
			emotions: [],
			...calm,
		};
		const later = advanceAffect(away, traits, 0, traits.moodHalfLifeMin * MIN, still, 0, together);
		expect(traits.home.p - later.mood.p).toBeCloseTo(0.2, 2);
	});

	it("noise", () => {
		const moved = advanceAffect(home, traits, 0, 60 * MIN, () => 1, 0, together);
		expect(moved.mood.p).toBeGreaterThan(traits.home.p);
	});
});

describe("moodOctant", () => {
	it("octants", () => {
		expect(moodOctant({ p: 0.25, a: -0.18, d: 0.12 })).toEqual({
			word: "relaxed",
			strength: "slightly",
		});
		expect(moodOctant({ p: -0.8, a: 0.8, d: -0.8 })).toEqual({
			word: "anxious",
			strength: "fully",
		});
		expect(moodOctant({ p: 0.01, a: 0.01, d: 0.01 }).strength).toBe("neutral");
	});
});
