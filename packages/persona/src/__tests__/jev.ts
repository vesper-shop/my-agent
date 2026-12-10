import { GESTURES, NEEDS, PROSPECTS, type Need, type Prospect } from "../sense";
import { GO_EMOTIONS } from "../user";

interface FullReading {
	emotion: Record<string, number>;
	intensity: number | number[];
	need: Need;
	reply: number;
	gesture: Record<string, number>;
	risk: number;
	forUser: number | number[];
	forMe: number | number[];
	prospect: Prospect;
	userAction: number | number[];
	appeal: number | number[];
	novelty: number | number[];
	relevance: number | number[];
}

const NEUTRAL = {
	need: "banter",
	reply: 1,
	gesture: { none: 1 },
	risk: 0,
	forUser: 2,
	forMe: 2,
	prospect: "none",
	userAction: 2,
	appeal: 2,
	novelty: 1,
	relevance: 2,
} satisfies Omit<FullReading, "emotion" | "intensity">;

function levels(x: number | number[]) {
	const p = Array.isArray(x) ? x : [0, 1, 2, 3, 4].map((i) => (i === x ? 1 : 0));
	return {
		type: "score",
		score: p.reduce((sum, q, i) => sum + q * i, 0),
		probabilities: Object.fromEntries(p.map((q, i) => [String(i), q])),
		confidence: Math.max(...p),
	};
}

function choice(options: readonly string[], given: Record<string, number>) {
	const entries = Object.entries(given);
	const ranked = options.map((k) => ({
		k,
		p: entries.filter(([key]) => key === k).reduce((sum, [, p]) => sum + p, 0),
	}));
	const best = ranked.reduce((a, b) => (b.p > a.p ? b : a));
	return {
		type: "choice",
		choice: best.k,
		probabilities: Object.fromEntries(ranked.map(({ k, p }) => [k, p])),
		confidence: best.p,
	};
}

export type Reading = Pick<FullReading, "emotion" | "intensity"> & Partial<FullReading>;

export function jev(reading: Reading) {
	const r = { ...NEUTRAL, ...reading };
	return {
		emotion: choice(GO_EMOTIONS, r.emotion),
		intensity: levels(r.intensity),
		need: choice(NEEDS, { [r.need]: 1 }),
		reply: { type: "noul", noul: r.reply },
		gesture: choice(GESTURES, r.gesture),
		risk: { type: "noul", noul: r.risk },
		forUser: levels(r.forUser),
		forMe: levels(r.forMe),
		prospect: choice(PROSPECTS, { [r.prospect]: 1 }),
		userAction: levels(r.userAction),
		appeal: levels(r.appeal),
		novelty: levels(r.novelty),
		relevance: levels(r.relevance),
	};
}
