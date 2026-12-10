import * as v from "valibot";
import { describe, expect, it } from "vite-plus/test";
import { choice, jev, noul, score, type Questions, type Run } from "../index";

describe("jev", () => {
	const questions: Questions = { risk: { type: "noul", instructions: "Is it risky?" } };

	it("gateway", async () => {
		const calls: Parameters<Run>[] = [];
		const decide = jev(
			async (...args) => (calls.push(args), { result: { answers: { risk: 0 } } }),
			"default",
		);
		expect(await decide({ message: "嗨" }, questions)).toEqual({ risk: 0 });
		expect(calls).toEqual([
			["typesafe/jev", { state: { message: "嗨" }, questions }, { gateway: { id: "default" } }],
		]);
	});

	it("unexpected reply", async () => {
		await expect(jev(async () => ({ answers: {} }), "default")({}, questions)).rejects.toThrow();
	});
});

describe("answers", () => {
	it("ranks a choice", () => {
		const answer = v.parse(choice(["a", "b"]), {
			type: "choice",
			choice: "b",
			probabilities: { a: 0.2, b: 0.8 },
			confidence: 0.8,
		});
		expect(answer.probabilities).toEqual([
			{ option: "b", p: 0.8 },
			{ option: "a", p: 0.2 },
		]);
	});

	it("needs every option", () => {
		const missing = { type: "choice", choice: "a", probabilities: { a: 1 }, confidence: 1 };
		expect(v.safeParse(choice(["a", "b"]), missing).success).toBe(false);
	});

	it("bounds", () => {
		expect(v.safeParse(noul, { type: "noul", noul: 1.2 }).success).toBe(false);
		const level = { type: "score", score: 3, probabilities: {}, confidence: 1 };
		expect(v.safeParse(score(["0", "1", "2"]), level).success).toBe(false);
	});
});
