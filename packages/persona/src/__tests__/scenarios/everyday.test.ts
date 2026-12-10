import { appraisal, perceived } from "../fixture";
import { describe, expect, it } from "vite-plus/test";
import type { SimEvent } from "../../simulate";
import { MIN, anxious, at, heartbeats, peak, routine, run, says, xiaoman } from "./kit";

describe("winning streak", () => {
	// Rutledge 2014 / Eldar 2016: a run of better-than-expected outcomes builds momentum
	// that tints what follows; the same plain news lands better after a streak.
	const good = (d: number): SimEvent[] =>
		says(at(d, 20), "今天又顺利！", {
			appraise: appraisal({
				cause: "对方又有好消息",
				fortune: { of: "user", desirability: 0.7 },
				desirability: 0.4,
			}),
		});
	const bad = (d: number): SimEvent[] =>
		says(at(d, 20), "今天又搞砸了", {
			appraise: appraisal({
				cause: "对方又不顺",
				fortune: { of: "user", desirability: -0.7 },
				desirability: -0.4,
			}),
		});
	const plain: SimEvent[] = says(at(4, 20), "今天一般般", {
		appraise: appraisal({ cause: "普通的一天", desirability: 0.1 }),
	});
	const up = run(anxious, at(0, 19), at(4, 22), [...[0, 1, 2, 3].flatMap(good), ...plain]);
	const down = run(anxious, at(0, 19), at(4, 22), [...[0, 1, 2, 3].flatMap(bad), ...plain]);

	it("momentum", () => {
		expect(up.at(at(3, 21)).momentum).toBeGreaterThan(0.05);
		expect(down.at(at(3, 21)).momentum).toBeLessThan(-0.05);
	});

	it("expectations", () => {
		expect(up.at(at(3, 21)).expectation).toBeGreaterThan(down.at(at(3, 21)).expectation);
	});

	it("contrast", () => {
		const [last] = down.felt.slice(-1);
		if (!last || last.delta === null) throw new Error("the plain day was not felt");
		expect(up.felt.at(-1)?.delta).toBeLessThan(last.delta);
	});

	it("tinted mood", () => {
		expect(up.at(at(4, 19)).p).toBeGreaterThan(down.at(at(4, 19)).p);
	});
});

describe("ghosted", () => {
	// Secure attachment: misses the user, reaches out once, does not chase or sulk.
	const r = run(xiaoman, at(0, 20), at(3, 23, 59), [...routine([0]), ...heartbeats(1, 3)]);

	it("reaches out once", () => {
		expect(r.beats.filter((b) => b.act)).toHaveLength(1);
	});

	it("stays calm", () => {
		expect(peak(r.samples, "stress", at(1, 0), at(3, 23))).toBeLessThan(0.05);
		expect(r.at(at(3, 22)).p).toBeGreaterThan(0);
	});
});

describe("late-night marathon", () => {
	const chat = Array.from({ length: 30 }, (_, i) =>
		says(at(0, 22) + i * 6 * MIN, "然后呢然后呢"),
	).flat();
	const r = run(xiaoman, at(0, 21), at(1, 2), chat);

	const quiet = run(xiaoman, at(0, 21), at(1, 2), []);

	it("social fatigue", () => {
		expect(r.at(at(0, 24)).tiredness).toBeGreaterThan(quiet.at(at(0, 24)).tiredness + 10);
		expect(r.at(at(0, 24)).lengthMax).toBeLessThan(quiet.at(at(0, 24)).lengthMax);
	});

	it("terse at night", () => {
		expect(r.at(at(0, 24)).lengthMax).toBeLessThan(r.at(at(0, 22)).lengthMax);
	});

	it("fast when sleepy", () => {
		for (const s of r.samples)
			if (s.tier === "fast") expect(["sleepy", "asleep"]).toContain(s.alertness);
	});
});

describe("withdrawal", () => {
	// Behaviour against the user's own baseline: much shorter than usual → care.
	const shrinking = [9, 10, 11].flatMap((d) => says(at(d, 21), "嗯"));
	const r = run(xiaoman, at(0, 19), at(11, 22), [
		...routine([0, 1, 2, 3, 4, 5, 6, 7, 8]),
		...shrinking,
	]);

	it("cares on change", () => {
		const s = r.at(at(11, 21, 5));
		expect(s.signals).toContain("much_shorter");
		expect(s.stakes).toBe(true);
		expect(s.reasoning).toBe("medium");
	});

	it("needs baseline", () => {
		const early = run(xiaoman, at(0, 19), at(0, 22), says(at(0, 21), "嗯"));
		expect(early.at(at(0, 21, 5)).signals).toEqual([]);
	});
});

describe("sudden joke", () => {
	const r = run(xiaoman, at(0, 13), at(0, 17), [
		...says(at(0, 14), "我家猫刚把自己关进衣柜了哈哈哈", {
			notice: perceived({ emotions: [{ label: "amusement", intensity: 0.9 }], cause: "猫关衣柜" }),
			appraise: appraisal({ cause: "猫把自己关进衣柜", appealingness: 0.6, desirability: 0.3 }),
		}),
	]);

	it("light lift", () => {
		const before = r.at(at(0, 13, 55)).p;
		expect(r.at(at(0, 14, 5)).p).toBeGreaterThan(before);
		const news = run(xiaoman, at(0, 13), at(0, 16), [
			...says(at(0, 14), "我面试过了！！", {
				notice: perceived({
					emotions: [{ label: "excitement", intensity: 0.9 }],
					cause: "面试通过",
				}),
				appraise: appraisal({ cause: "对方面试通过", fortune: { of: "user", desirability: 0.9 } }),
			}),
		]);
		expect(r.at(at(0, 14, 15)).p - before).toBeLessThan(news.at(at(0, 14, 15)).p - before);
		// Mood inertia (half-life 2–6 h by neuroticism) keeps a trace, but most is gone.
		const lift = peak(r.samples, "p", at(0, 14), at(0, 15)) - before;
		expect(r.at(at(0, 16)).p - before).toBeLessThan(lift / 2);
		expect(r.at(at(0, 14, 5))).toMatchObject({ stakes: false, reasoning: "low" });
		// The user's amusement is momentary: the estimate is back near neutral in hours.
		expect(r.at(at(0, 17)).userP).toBeLessThan(0.2);
	});
});
