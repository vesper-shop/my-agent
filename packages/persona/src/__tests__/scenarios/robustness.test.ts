import { appraisal } from "../fixture";
import { describe, expect, it } from "vite-plus/test";
import * as engine from "../../engine";
import { seeded, simulate, type SimEvent } from "../../simulate";
import { deriveTraits } from "../../traits";
import { HOUR, MIN, anxious, at, run, says, steady, sunny, xiaoman } from "./kit";

describe("over-reported feelings", () => {
	const flood: SimEvent[] = [
		{ at: at(0, 10), user: "嗨" },
		...Array.from({ length: 10 }, (): SimEvent => ({
			at: at(0, 10),
			appraise: appraisal({ cause: "开心", desirability: 1 }),
		})),
	];
	const r = run(xiaoman, at(0, 9), at(0, 12), flood);

	it("appraisal cap", () => {
		expect(r.felt.filter((f) => f.emotions.length > 0)).toHaveLength(3);
	});

	it("no ceiling pin", () => {
		expect(peak(r.samples, "p")).toBeLessThan(0.9);
	});
});

const peak = (samples: { p: number }[], key: "p") => Math.max(...samples.map((s) => s[key]));

describe("random month", () => {
	// Random events from a seeded generator; the mood is an Ornstein–Uhlenbeck process
	// with personality-scaled noise, so its long-run mean should sit near the home base
	// and it must never leave the PAD cube or produce NaN.
	for (const character of [xiaoman, anxious, steady, sunny]) {
		it(`${character.name}: bounded, finite, and centred on its home base`, () => {
			const rnd = seeded(42);
			const events: SimEvent[] = [];
			for (let d = 0; d < 30; d++)
				for (let k = 0; k < 4; k++) {
					const t = at(d, 9 + Math.floor(rnd() * 14), Math.floor(rnd() * 60));
					events.push(
						...says(t, "…", {
							appraise: appraisal({
								cause: "随机事件",
								desirability: Math.round((rnd() * 2 - 1) * 100) / 100,
							}),
						}),
					);
				}
			const g = seeded(9);
			const noise = () => Math.sqrt(-2 * Math.log(1 - g())) * Math.cos(2 * Math.PI * g());
			const traits = deriveTraits(character.ocean);
			const e = { character, traits, gaussian: noise, senses: false, theirs: character.timezone };
			let s = engine.initial(e, at(0, 8));
			const queue = events.sort((x, y) => x.at - y.at);
			const ps: number[] = [];
			for (let t = at(0, 8); t < at(30, 8); t += 30 * MIN) {
				for (let ev = queue[0]; ev && ev.at <= t; ev = queue[0]) {
					queue.shift();
					s = engine.advance(e, s, ev.at);
					if ("user" in ev) s = engine.userMessage(e, s, ev.user);
					else if ("appraise" in ev) s = engine.feel(e, s, ev.appraise).snapshot;
					else if ("companion" in ev) s = engine.companionMessage(e, s);
				}
				s = engine.advance(e, s, t);
				for (const x of [s.mood.p, s.mood.a, s.mood.d, s.stress]) {
					expect(Number.isFinite(x)).toBe(true);
					expect(Math.abs(x)).toBeLessThanOrEqual(1);
				}
				const p = engine.policy(e, s);
				expect(p.temperature).toBeGreaterThanOrEqual(0.5);
				expect(p.temperature).toBeLessThanOrEqual(1);
				ps.push(s.mood.p);
			}
			const mean = ps.reduce((a, b) => a + b, 0) / ps.length;
			expect(Math.abs(mean - traits.home.p)).toBeLessThan(0.15);
		});
	}
});

describe("determinism", () => {
	it("deterministic", () => {
		const script = says(at(0, 10), "hi", {
			appraise: appraisal({ cause: "x", desirability: 0.5 }),
		});
		const replay = () =>
			simulate({
				character: xiaoman,
				start: at(0, 9),
				end: at(1, 9),
				events: script,
				everyMs: 15 * MIN,
				seed: 1,
			});
		const a = replay();
		const b = replay();
		expect(a.samples).toEqual(b.samples);
	});

	it("step invariant", () => {
		const script = says(at(0, 10), "hi", {
			appraise: appraisal({ cause: "x", desirability: 0.5 }),
		});
		const coarse = simulate({
			character: xiaoman,
			start: at(0, 9),
			end: at(0, 15),
			events: script,
			everyMs: HOUR,
			seed: 1,
		});
		const fine = simulate({
			character: xiaoman,
			start: at(0, 9),
			end: at(0, 15),
			events: script,
			everyMs: 5 * MIN,
			seed: 1,
		});
		const [end] = fine.samples.slice(-1);
		if (!end) throw new Error("no samples");
		expect(coarse.samples.at(-1)?.p).toBeCloseTo(end.p, 2);
	});
});
