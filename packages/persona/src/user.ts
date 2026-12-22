import { zone } from "@my-agent/core";
import * as v from "valibot";
import type { Pad } from "./traits";

const UserEmotion = v.picklist([
	"admiration",
	"amusement",
	"anger",
	"annoyance",
	"approval",
	"caring",
	"confusion",
	"curiosity",
	"desire",
	"disappointment",
	"disapproval",
	"disgust",
	"embarrassment",
	"excitement",
	"fear",
	"gratitude",
	"grief",
	"joy",
	"love",
	"nervousness",
	"optimism",
	"pride",
	"realization",
	"relief",
	"remorse",
	"sadness",
	"surprise",
	"neutral",
]);
export type UserEmotion = v.InferOutput<typeof UserEmotion>;
export const GO_EMOTIONS = UserEmotion.options;

const LABEL_PAD: Record<UserEmotion, Pad> = {
	admiration: { p: 0.938, a: 0.166, d: 0.452 },
	amusement: { p: 0.858, a: 0.674, d: 0.606 },
	anger: { p: -0.666, a: 0.73, d: 0.314 },
	annoyance: { p: -0.666, a: 0.436, d: -0.316 },
	approval: { p: 0.708, a: -0.08, d: 0.778 },
	caring: { p: 0.27, a: -0.062, d: 0.0 },
	confusion: { p: -0.49, a: 0.334, d: -0.446 },
	curiosity: { p: 0.5, a: 0.51, d: -0.074 },
	desire: { p: 0.792, a: 0.384, d: 0.294 },
	disappointment: { p: -0.77, a: -0.02, d: -0.328 },
	disapproval: { p: -0.83, a: 0.102, d: -0.266 },
	disgust: { p: -0.896, a: 0.55, d: -0.366 },
	embarrassment: { p: -0.714, a: 0.37, d: -0.548 },
	excitement: { p: 0.792, a: 0.368, d: 0.462 },
	fear: { p: -0.854, a: 0.68, d: -0.414 },
	gratitude: { p: 0.77, a: -0.118, d: 0.22 },
	grief: { p: -0.86, a: 0.28, d: -0.052 },
	joy: { p: 0.96, a: 0.648, d: 0.588 },
	love: { p: 1.0, a: 0.038, d: 0.346 },
	nervousness: { p: -0.674, a: 0.83, d: -0.518 },
	optimism: { p: 0.898, a: 0.13, d: 0.628 },
	pride: { p: 0.458, a: 0.268, d: 0.696 },
	realization: { p: 0.108, a: 0.02, d: 0.672 },
	relief: { p: 0.688, a: -0.444, d: -0.038 },
	remorse: { p: -0.794, a: 0.346, d: -0.246 },
	sadness: { p: -0.896, a: -0.424, d: -0.672 },
	surprise: { p: 0.75, a: 0.75, d: 0.124 },
	neutral: { p: -0.062, a: -0.632, d: -0.286 },
};

export interface Perception {
	emotions: { label: UserEmotion; intensity: number }[];
	need: string | null;
	cause: string;
	risk: boolean;
	at: number;
}

export interface Belief {
	pad: Pad;
	variance: number;
	at: number;
	baseline: Pad;
	halfLifeH: number;
}

const LONG = 48;
const MEDIUM = 4;
const SHORT = 0.75;
const EPISODE_HALF_LIFE_H: Record<UserEmotion, number> = {
	admiration: MEDIUM,
	amusement: SHORT, // not in the study; momentary like surprise
	anger: MEDIUM,
	annoyance: SHORT,
	approval: MEDIUM,
	caring: MEDIUM,
	confusion: SHORT,
	curiosity: SHORT,
	desire: MEDIUM,
	disappointment: LONG / 2,
	disapproval: MEDIUM,
	disgust: SHORT,
	embarrassment: SHORT,
	excitement: MEDIUM,
	fear: SHORT,
	gratitude: MEDIUM,
	grief: LONG,
	joy: MEDIUM,
	love: MEDIUM,
	nervousness: MEDIUM, // anxiety about an upcoming event lasts until it is over
	optimism: MEDIUM,
	pride: MEDIUM,
	realization: SHORT,
	relief: SHORT,
	remorse: LONG / 2,
	sadness: LONG,
	surprise: SHORT,
	neutral: MEDIUM,
};

const BASELINE_RATE = 0.05;

export interface UserModel {
	recent: Perception[];
	belief: Belief;
	typicalLength: number;
	zone: string;
	hours: number[];
	samples: number;
	lastMessageAt: number | null;
	riskAt: number | null;
}

const ZERO: Pad = { p: 0, a: 0, d: 0 };

export const newUserModel = (now: number, timezone: string): UserModel => ({
	recent: [],
	belief: { pad: ZERO, variance: 1, at: now, baseline: ZERO, halfLifeH: MEDIUM },
	typicalLength: 0,
	zone: timezone,
	hours: Array.from({ length: 24 }, () => 0),
	samples: 0,
	lastMessageAt: null,
	riskAt: null,
});

const KEEP = 8;
const WEIGHT = 0.1;

const DRIFT_PER_HOUR = 0.08;
const MAX_VARIANCE = 1;

export function predictBelief(belief: Belief, now: number): Belief {
	const hours = Math.max(0, now - belief.at) / 3_600_000;
	const k = Math.pow(0.5, hours / belief.halfLifeH);
	const b = belief.baseline;
	return {
		...belief,
		pad: {
			p: b.p + (belief.pad.p - b.p) * k,
			a: b.a + (belief.pad.a - b.a) * k,
			d: b.d + (belief.pad.d - b.d) * k,
		},
		variance: Math.min(MAX_VARIANCE, belief.variance + DRIFT_PER_HOUR * hours),
		at: now,
	};
}

function updateBelief(belief: Belief, perception: Perception): Belief {
	const prior = predictBelief(belief, perception.at);
	const total = perception.emotions.reduce((sum, e) => sum + e.intensity, 0);
	if (total === 0) return prior;
	const z = perception.emotions.reduce(
		(acc, e) => {
			const pad = LABEL_PAD[e.label];
			const w = e.intensity / total;
			return { p: acc.p + pad.p * w, a: acc.a + pad.a * w, d: acc.d + pad.d * w };
		},
		{ p: 0, a: 0, d: 0 },
	);
	const strength = Math.max(...perception.emotions.map((e) => e.intensity));
	const spread =
		perception.emotions.reduce((sum, e) => {
			const pad = LABEL_PAD[e.label];
			return (
				sum + (e.intensity / total) * ((pad.p - z.p) ** 2 + (pad.a - z.a) ** 2 + (pad.d - z.d) ** 2)
			);
		}, 0) / 3;
	const noise = 0.3 / (strength + 0.1) + spread;
	const gain = prior.variance / (prior.variance + noise);
	const logHalfLife = perception.emotions.reduce(
		(sum, e) => sum + Math.log(EPISODE_HALF_LIFE_H[e.label]) * (e.intensity / total),
		0,
	);
	const halfLifeH = Math.exp((1 - gain) * Math.log(prior.halfLifeH) + gain * logHalfLife);
	const toward = (from: Pad, to: Pad, rate: number): Pad => ({
		p: from.p + rate * (to.p - from.p),
		a: from.a + rate * (to.a - from.a),
		d: from.d + rate * (to.d - from.d),
	});
	return {
		baseline: toward(prior.baseline, z, BASELINE_RATE),
		halfLifeH,
		pad: toward(prior.pad, z, gain),
		variance: (1 - gain) * prior.variance,
		at: perception.at,
	};
}

export function perceive(model: UserModel, perception: Perception): UserModel {
	return {
		...model,
		recent: [...model.recent, perception].slice(-KEEP),
		belief: updateBelief(model.belief, perception),
		riskAt: perception.risk ? perception.at : model.riskAt,
	};
}

export const confidence = (belief: Belief, now: number) =>
	1 - predictBelief(belief, now).variance / MAX_VARIANCE;

export function recordUserMessage(
	model: UserModel,
	length: number,
	localHour: number,
	at: number,
): UserModel {
	const hours = model.hours.map((n, h) => n * 0.98 + (h === localHour ? 1 : 0));
	const typicalLength =
		length === 0
			? model.typicalLength
			: model.typicalLength === 0
				? length
				: model.typicalLength + WEIGHT * (length - model.typicalLength);
	return { ...model, hours, typicalLength, samples: model.samples + 1, lastMessageAt: at };
}

export const hourOf = (timezone: string, at: number) => Math.floor(zone(timezone).minutes(at) / 60);

export function rezone(model: UserModel, timezone: string, now: number): UserModel {
	const shift = Math.round((zone(timezone).minutes(now) - zone(model.zone).minutes(now)) / 60);
	const k = ((shift % 24) + 24) % 24;
	return {
		...model,
		zone: timezone,
		hours: [...model.hours.slice(24 - k), ...model.hours.slice(0, 24 - k)],
	};
}

export function usual(model: UserModel, hour: number): boolean {
	if (model.samples < 20) return true;
	const peak = Math.max(...model.hours);
	const at = model.hours[hour];
	if (typeof at !== "number") throw new RangeError(`Invalid local hour ${hour}`);
	return peak === 0 || at / peak >= 0.15;
}

export type Signal = "unusual_hour" | "much_shorter" | "much_longer";

export function signals(
	model: UserModel,
	message: { length: number; localHour: number },
): Signal[] {
	if (model.samples < 20) return [];
	const out: Signal[] = [];
	if (!usual(model, message.localHour)) out.push("unusual_hour");
	if (message.length === 0) return out;
	if (message.length < 0.4 * model.typicalLength) out.push("much_shorter");
	if (message.length > 2.5 * model.typicalLength) out.push("much_longer");
	return out;
}
