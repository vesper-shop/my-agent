import { appraisal, perceived } from "../fixture";
import { describe, expect, it } from "vite-plus/test";
import type { SimEvent } from "../../simulate";
import { anxious, at, cool, loner, peak, run, says, steady, sunny, warm, type Played } from "./kit";

const criticism = (time: number): SimEvent[] =>
	says(time, "你上次说的那个建议，害我被老板骂了", {
		notice: perceived({ emotions: [{ label: "annoyance", intensity: 0.6 }], cause: "被老板骂" }),
		appraise: appraisal({
			cause: "我的建议害对方被骂",
			action: { agent: "self", praiseworthiness: -0.7 },
			desirability: -0.6,
		}),
	});

describe("neuroticism", () => {
	const window: [number, number] = [at(0, 9), at(0, 18)];
	const a = run(anxious, ...window, criticism(at(0, 10)));
	const s = run(steady, ...window, criticism(at(0, 10)));

	it("anxious harder", () => {
		const drop = (r: Played) =>
			r.at(at(0, 9, 55)).p - peak(r.samples, "p", at(0, 10), at(0, 11), "min");
		expect(drop(a)).toBeGreaterThan(drop(s) * 1.2);
	});

	it("anxious stress", () => {
		expect(peak(a.samples, "stress", ...window)).toBeGreaterThan(
			peak(s.samples, "stress", ...window),
		);
	});

	it("anxious inertia", () => {
		const halfRecovered = (r: Played) => {
			const base = r.at(at(0, 9, 55)).p;
			const low = peak(r.samples, "p", at(0, 10), at(0, 11), "min");
			const bottom = r.samples.find((x) => x.at >= at(0, 10) && x.p === low);
			if (!bottom) throw new Error("no low point");
			const half = r.samples.find((x) => x.at > bottom.at && x.p >= low + 0.5 * (base - low));
			if (!half) throw new Error("never half recovered");
			return half.at - bottom.at;
		};
		expect(halfRecovered(a)).toBeGreaterThan(halfRecovered(s));
	});

	// OCC: blameworthy own action + bad outcome = remorse (shame + distress).
	it("both remorseful", () => {
		for (const r of [a, s]) {
			expect(r.felt[0]?.emotions.map((e) => e.kind)).toEqual(["remorse"]);
			expect(r.at(at(0, 10, 5)).tendency).toBe("repair");
		}
	});
});

describe("extraversion", () => {
	const chat = says(at(0, 20), "今天好无聊啊", {
		notice: perceived({ emotions: [{ label: "neutral", intensity: 0.6 }], cause: "无聊" }),
	});
	const o = run(sunny, at(0, 19), at(0, 21), chat);
	const l = run(loner, at(0, 19), at(0, 21), chat);

	it("outgoing happier", () => {
		expect(o.at(at(0, 19)).p).toBeGreaterThan(l.at(at(0, 19)).p);
	});

	it("outgoing says more", () => {
		expect(o.at(at(0, 20, 5)).lengthMax).toBeGreaterThan(l.at(at(0, 20, 5)).lengthMax);
		expect(o.at(at(0, 20, 5)).maxBubbles).toBeGreaterThanOrEqual(l.at(at(0, 20, 5)).maxBubbles);
	});

	it("outgoing lonelier", () => {
		const lonely = (r: Played) =>
			r.samples.filter((x) => x.drive === "connection" && x.driveValue > 0.6).map((x) => x.at);
		const quiet = run(sunny, at(0, 9), at(2, 9), []);
		const quietLoner = run(loner, at(0, 9), at(2, 9), []);
		expect(Math.min(...lonely(quiet))).toBeLessThan(Math.min(...lonely(quietLoner)));
	});
});

describe("agreeableness", () => {
	const down: SimEvent[] = Array.from({ length: 7 }, (_, d) =>
		says(at(d, 21), "还是提不起劲", {
			notice: perceived({ emotions: [{ label: "sadness", intensity: 0.7 }], cause: "持续低落" }),
		}),
	).flat();
	const w = run(warm, at(0, 20), at(6, 23), down);
	const c = run(cool, at(0, 20), at(6, 23), down);
	const sag = (r: Played) => r.at(at(0, 20)).p - r.at(at(6, 22)).p;

	it("warm contagion", () => {
		expect(sag(w)).toBeGreaterThan(sag(c));
	});

	it("no depression", () => {
		expect(w.at(at(6, 22)).p).toBeGreaterThan(-0.2);
	});
});
