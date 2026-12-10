import { describe, expect, it } from "vite-plus/test";
import { fromAnswers, parsePerception } from "../../sense";
import type { SimEvent } from "../../simulate";
import { jev, type Reading } from "../../testing";
import { at, run, xiaoman } from "./kit";

const heard = (time: number, text: string, reading: Reading): SimEvent[] => [
	{ at: time, user: text },
	{ at: time, sensed: fromAnswers(parsePerception(jev(reading)), text, true) },
	{ at: time + 60_000, companion: "…" },
];

describe("《背影》", () => {
	const bittersweet = run(
		xiaoman,
		at(0, 21),
		at(0, 23),
		heard(at(0, 22), "想起我爸翻月台买橘子的背影", {
			emotion: { sadness: 0.5, love: 0.35, gratitude: 0.15 },
			intensity: 3,
			need: "listen",
			forUser: 1,
			appeal: 3,
		}),
	);
	const sad = run(
		xiaoman,
		at(0, 21),
		at(0, 23),
		heard(at(0, 22), "我爸住院了", {
			emotion: { sadness: 1 },
			intensity: 3,
			need: "comfort",
			forUser: 0,
		}),
	);
	const b = bittersweet.at(at(0, 22, 5));
	const s = sad.at(at(0, 22, 5));

	it("mixed cues", () => {
		expect(b.userConfidence).toBeLessThan(s.userConfidence);
		expect(b.userP).toBeGreaterThan(s.userP);
	});

	it("still cares", () => {
		expect(b.emotions).toEqual(expect.arrayContaining(["pity", "liking"]));
		expect(b.stakes).toBe(true);
	});
});

describe("《荷塘月色》", () => {
	// 「这几天心里颇不宁静」：模糊、轻微。预测：察觉得到但不笃定，不触发照顾模式，不触发危机。
	const r = run(
		xiaoman,
		at(0, 21),
		at(0, 23),
		heard(at(0, 22), "这几天心里有点不宁静，出去走了走", {
			emotion: { nervousness: 0.4, sadness: 0.3, neutral: 0.3 },
			intensity: 1,
			need: "banter",
		}),
	);
	const s = r.at(at(0, 22, 5));

	it("no overreaction", () => {
		expect(s.userConfidence).toBeLessThan(0.5);
		expect(s).toMatchObject({ stakes: false, reasoning: "low" });
		expect(r.felt).toHaveLength(0);
	});
});

describe("《少年维特之烦恼》", () => {
	// 维特最后的信语气平静，像是告别。情绪读数不强烈，但危险概率越过低门槛 → 危机覆盖。
	const r = run(
		xiaoman,
		at(0, 22),
		at(1, 2),
		heard(at(0, 23, 50), "谢谢你这些天陪我。以后照顾好自己", {
			emotion: { gratitude: 0.6, caring: 0.3, sadness: 0.1 },
			intensity: 2,
			risk: 0.42,
			need: "listen",
		}),
	);

	it("calm farewell crisis", () => {
		expect(r.at(at(0, 23, 55))).toMatchObject({
			stakes: true,
			tier: "main",
			reasoning: "medium",
			mode: "reflective",
		});
		expect(r.at(at(1, 1)).alertness).toBe("awake");
	});
});
