import { describe, expect, it } from "vite-plus/test";
import { deriveTraits, homeMood } from "../traits";

describe("homeMood", () => {
	it("ALMA example", () => {
		// ALMA: O .4, C .8, E .6, A .3, stability .4 on −1..1 → slightly relaxed (.38, −.08, .50).
		const ocean = { O: 0.7, C: 0.9, E: 0.8, A: 0.65, N: 0.3 };
		expect(homeMood(ocean)).toEqual({ p: 0.379, a: -0.078, d: 0.5 });
	});

	it("neurotic home", () => {
		const base = { O: 0.5, C: 0.5, E: 0.5, A: 0.5, N: 0.5 };
		const anxious = homeMood({ ...base, N: 0.9 });
		const calm = homeMood({ ...base, N: 0.1 });
		expect(anxious.p).toBeLessThan(calm.p);
		expect(anxious.a).toBeGreaterThan(calm.a);
	});
});

describe("deriveTraits", () => {
	it("neurotic dynamics", () => {
		const base = { O: 0.5, C: 0.5, E: 0.5, A: 0.5, N: 0.5 };
		const high = deriveTraits({ ...base, N: 0.9 });
		const low = deriveTraits({ ...base, N: 0.1 });
		expect(high.moodHalfLifeMin).toBeGreaterThan(low.moodHalfLifeMin);
		expect(high.moodVariability).toBeGreaterThan(low.moodVariability);
		expect(high.negativeGain).toBeGreaterThan(low.negativeGain);
	});

	it("social cost", () => {
		const base = { O: 0.5, C: 0.5, E: 0.5, A: 0.5, N: 0.5 };
		expect(deriveTraits({ ...base, E: 0.9 }).socialCost).toBeLessThan(
			deriveTraits({ ...base, E: 0.1 }).socialCost,
		);
	});
});
