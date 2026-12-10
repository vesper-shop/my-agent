import { describe, expect, it } from "vite-plus/test";
import { alertness, circadian, sleepPressure, spend, tiredness, type Body } from "../body";
import { deriveTraits } from "../traits";
import { character, shanghai } from "./fixture";

const rested: Body = { social: 0, at: 0, sleepUntil: null };

describe("two-process model", () => {
	it("sleep pressure", () => {
		expect(sleepPressure(character, shanghai(8, 30))).toBeCloseTo(0.093, 2);
		expect(sleepPressure(character, shanghai(0, 29))).toBeCloseTo(0.624, 2);
		expect(sleepPressure(character, shanghai(4, 30))).toBeLessThan(0.3);
	});

	it("circadian", () => {
		expect(circadian(character, shanghai(18, 30))).toBeCloseTo(1);
		expect(circadian(character, shanghai(6, 30))).toBeCloseTo(-1);
	});

	it("alertness", () => {
		expect(alertness(rested, character, shanghai(10))).toBe("awake");
		expect(alertness(rested, character, shanghai(23, 45))).toBe("tired");
		expect(alertness(rested, character, shanghai(3))).toBe("asleep");
		expect(tiredness(rested, character, shanghai(23, 45))).toBeGreaterThan(
			tiredness(rested, character, shanghai(18)),
		);
	});

	it("fatigue", () => {
		const traits = deriveTraits(character.ocean);
		let body = rested;
		for (let i = 0; i < 30; i++) body = spend(body, traits, false);
		expect(alertness(body, character, shanghai(15))).not.toBe("awake");
		expect(alertness({ ...rested, sleepUntil: shanghai(18) }, character, shanghai(15))).toBe(
			"asleep",
		);
	});

	it("a long chat tires her but never puts her to sleep", () => {
		const traits = deriveTraits(character.ocean);
		let body = rested;
		for (let i = 0; i < 200; i++) body = spend(body, traits, true);
		expect(alertness(body, character, shanghai(10, 30))).toBe("tired");
		expect(alertness(body, character, shanghai(23, 45))).toBe("sleepy");
	});
});
