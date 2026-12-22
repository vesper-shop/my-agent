import { DAY, MINUTE } from "@my-agent/core";
import { experience, fadeMomentum, momentumMood, type Momentum } from "./reward";
import type { Pad, Traits } from "./traits";

export type OccEmotion =
	| "admiration"
	| "anger"
	| "disliking"
	| "disappointment"
	| "distress"
	| "fear"
	| "fearsConfirmed"
	| "gloating"
	| "gratification"
	| "gratitude"
	| "happyFor"
	| "hate"
	| "hope"
	| "joy"
	| "liking"
	| "love"
	| "pity"
	| "pride"
	| "relief"
	| "remorse"
	| "reproach"
	| "resentment"
	| "satisfaction"
	| "shame"
	| "surprise"
	| "boredom"
	| "longing";

export const OCC: Record<OccEmotion, Pad> = {
	admiration: { p: 0.5, a: 0.3, d: -0.2 },
	anger: { p: -0.51, a: 0.59, d: 0.25 },
	disliking: { p: -0.4, a: 0.2, d: 0.1 },
	disappointment: { p: -0.3, a: 0.1, d: -0.4 },
	distress: { p: -0.4, a: -0.2, d: -0.5 },
	fear: { p: -0.64, a: 0.6, d: -0.43 },
	fearsConfirmed: { p: -0.5, a: -0.3, d: -0.7 },
	gloating: { p: 0.3, a: -0.3, d: -0.1 },
	gratification: { p: 0.6, a: 0.5, d: 0.4 },
	gratitude: { p: 0.4, a: 0.2, d: -0.3 },
	happyFor: { p: 0.4, a: 0.2, d: 0.2 },
	hate: { p: -0.6, a: 0.6, d: 0.3 },
	hope: { p: 0.2, a: 0.2, d: -0.1 },
	joy: { p: 0.4, a: 0.2, d: 0.1 },
	liking: { p: 0.4, a: 0.16, d: -0.24 },
	love: { p: 0.3, a: 0.1, d: 0.2 },
	pity: { p: -0.4, a: -0.2, d: -0.5 },
	pride: { p: 0.4, a: 0.3, d: 0.3 },
	relief: { p: 0.2, a: -0.3, d: 0.4 },
	remorse: { p: -0.3, a: 0.1, d: -0.6 },
	reproach: { p: -0.3, a: -0.1, d: 0.4 },
	resentment: { p: -0.2, a: -0.3, d: -0.2 },
	satisfaction: { p: 0.3, a: -0.2, d: 0.4 },
	shame: { p: -0.3, a: 0.1, d: -0.6 },
	surprise: { p: 0, a: 0.75, d: 0.12 },
	boredom: { p: -0.67, a: -0.72, d: -0.49 },
	longing: { p: -0.8, a: 0.2, d: -0.6 },
};

export interface Appraisal {
	cause: string;
	desirability: number | null;
	prospect: "unconfirmed" | "confirmed" | "disconfirmed" | null;
	fortune: { of: "user" | "liked" | "disliked"; desirability: number } | null;
	action: { agent: "self" | "user"; praiseworthiness: number } | null;
	appealingness: number | null;
	novelty: number | null;
	relevance: number | null;
	control: number | null;
}

export interface ActiveEmotion {
	kind: OccEmotion;
	intensity: number;
	cause: string;
	at: number;
	persistence: number;
}

const PERSISTENCE: Record<OccEmotion, number> = {
	distress: 2.31,
	disappointment: 2.31,
	pity: 2.31,
	fearsConfirmed: 2.31,
	shame: 1.38,
	pride: 1.34,
	gratification: 1.34,
	joy: 1.3,
	satisfaction: 1.3,
	happyFor: 1.3,
	liking: 1.3,
	love: 1.3,
	gloating: 1.3,
	remorse: 1.26,
	admiration: 1.07,
	gratitude: 1.07,
	anger: 0.91,
	resentment: 0.91,
	relief: 0.79,
	surprise: 0.76,
	fear: 0.72,
	hope: 0.72,
	reproach: 0.59,
	disliking: 0.59,
	hate: 0.59,
	boredom: 0.56,
	longing: 2.31,
};

const RELEVANCE_FLOOR = 0.3;
const SURPRISE_FROM = 0.5;
const BOREDOM_FROM = 0.4;
const STRESS_TAU_MIN = 90;
const MOMENTUM_WEIGHT = 0.35;
const SURPRISE_AROUSAL = 0.25;
const HABITUATION_WINDOW_MS = 3 * 3_600_000;
const HABITUATION_FACTOR = 0.75;
const MOOD_CHANGE_MIN = 10;
const MOOD_REACH = 0.6;
const FAINT = 0.05;
const LONGING_HALF_MS = 1.5 * DAY;

const relevanceScale = ({ relevance }: Appraisal) =>
	relevance === null ? 1 : RELEVANCE_FLOOR + (1 - RELEVANCE_FLOOR) * relevance;

const persistenceOf = (kind: OccEmotion, { relevance }: Appraisal) =>
	PERSISTENCE[kind] * (relevance === null ? 1 : 0.5 + relevance);

export function emotionsFrom(appraisal: Appraisal): { kind: OccEmotion; intensity: number }[] {
	const out: { kind: OccEmotion; intensity: number }[] = [];
	const relevance = relevanceScale(appraisal);
	const add = (kind: OccEmotion, value: number, scale: number) => {
		const intensity = Math.min(1, Math.abs(value) * scale);
		if (intensity >= FAINT) out.push({ kind, intensity });
	};
	const d = appraisal.desirability;
	const act = appraisal.action;
	const cannotCope = appraisal.control !== null && appraisal.control < 0;

	if (d !== null && act) {
		const good = d > 0;
		const praised = act.praiseworthiness > 0;
		const strength = (Math.abs(d) + Math.abs(act.praiseworthiness)) / 2;
		if (act.agent === "self")
			add(
				good && praised
					? "gratification"
					: !good && !praised
						? cannotCope
							? "shame"
							: "remorse"
						: good
							? "joy"
							: "distress",
				strength,
				relevance,
			);
		else
			add(
				good && praised ? "gratitude" : !good && !praised ? "anger" : good ? "joy" : "distress",
				strength,
				relevance,
			);
	} else {
		if (d !== null) {
			const kind =
				appraisal.prospect === "unconfirmed"
					? d > 0
						? "hope"
						: "fear"
					: appraisal.prospect === "confirmed"
						? d > 0
							? "satisfaction"
							: "fearsConfirmed"
						: appraisal.prospect === "disconfirmed"
							? d > 0
								? "disappointment"
								: "relief"
							: d > 0
								? "joy"
								: "distress";
			add(kind, d, relevance);
		}
		if (act) {
			const p = act.praiseworthiness;
			add(
				act.agent === "self" ? (p > 0 ? "pride" : "shame") : p > 0 ? "admiration" : "reproach",
				p,
				relevance,
			);
		}
	}

	const f = appraisal.fortune;
	if (f) {
		const good = f.desirability > 0;
		add(
			f.of === "disliked" ? (good ? "resentment" : "gloating") : good ? "happyFor" : "pity",
			f.desirability,
			relevance,
		);
	}
	const look = appraisal.appealingness;
	if (look !== null) {
		add(
			Math.abs(look) > 0.7 ? (look > 0 ? "love" : "hate") : look > 0 ? "liking" : "disliking",
			look,
			1,
		);
	}
	const novelty = appraisal.novelty;
	if (novelty === null) return out;
	if (novelty >= SURPRISE_FROM) add("surprise", (novelty - SURPRISE_FROM) / (1 - SURPRISE_FROM), 1);
	if (appraisal.relevance !== null) {
		const dull = (1 - appraisal.relevance) * (1 - novelty);
		if (dull > BOREDOM_FROM) add("boredom", (dull - BOREDOM_FROM) / (1 - BOREDOM_FROM), 1);
	}
	return out;
}

export interface Affect {
	mood: Pad;
	emotions: ActiveEmotion[];
	momentum: Momentum;
	stress: number;
}

function rewardOf(appraisal: Appraisal, traits: Traits): number | null {
	const parts: number[] = [];
	if (appraisal.desirability !== null) {
		const d = appraisal.desirability;
		parts.push(
			appraisal.prospect === "unconfirmed"
				? 0.5 * d
				: appraisal.prospect === "disconfirmed"
					? -d
					: d,
		);
	}
	if (appraisal.fortune && appraisal.fortune.of !== "disliked")
		parts.push((0.4 + 2 * traits.contagion) * appraisal.fortune.desirability);
	if (appraisal.action !== null && appraisal.action.agent === "user")
		parts.push(0.5 * appraisal.action.praiseworthiness);
	if (!parts.length) return null;
	const mean = parts.reduce((a, b) => a + b, 0) / parts.length;
	return mean * relevanceScale(appraisal);
}

const decay = (ms: number, halfLifeMin: number) => Math.pow(0.5, ms / (halfLifeMin * MINUTE));
const norm = (v: Pad) => Math.hypot(v.p, v.a, v.d);
const clampPad = (v: Pad): Pad => {
	const c = (n: number) => Math.max(-1, Math.min(1, n));
	return { p: c(v.p), a: c(v.a), d: c(v.d) };
};

function habituation(active: ActiveEmotion[], kind: OccEmotion, now: number): number {
	const repeats = active.filter(
		(e) => e.kind === kind && now - e.at < HABITUATION_WINDOW_MS,
	).length;
	return Math.pow(HABITUATION_FACTOR, repeats);
}

export function appraise(
	affect: Affect,
	traits: Traits,
	appraisal: Appraisal,
	now: number,
): Affect & { delta: number | null } {
	const negativeGain = traits.negativeGain * (1 + 0.5 * affect.stress);
	const added = emotionsFrom(appraisal).map(({ kind, intensity }) => ({
		kind,
		intensity: Math.min(
			1,
			intensity * (OCC[kind].p > 0 ? 1 : negativeGain) * habituation(affect.emotions, kind, now),
		),
		cause: appraisal.cause,
		at: now,
		persistence: persistenceOf(kind, appraisal),
	}));
	const emotions = [...affect.emotions, ...added];
	const reward = rewardOf(appraisal, traits);
	if (reward === null) return { ...affect, emotions, delta: null };
	const { momentum, delta } = experience(affect.momentum, reward, traits);
	const mood = clampPad({ ...affect.mood, a: affect.mood.a + SURPRISE_AROUSAL * Math.abs(delta) });
	return { ...affect, mood, momentum, emotions, delta };
}

export function effectiveHome(traits: Traits, momentum: Momentum, contagionShift: number): Pad {
	return clampPad({
		...traits.home,
		p: traits.home.p + MOMENTUM_WEIGHT * momentumMood(momentum) + contagionShift,
	});
}

function emotionCenter(emotions: ActiveEmotion[]): { at: Pad; intensity: number } | null {
	const total = emotions.reduce((sum, e) => sum + e.intensity, 0);
	if (total === 0) return null;
	const sum = emotions.reduce(
		(acc, e) => ({
			p: acc.p + OCC[e.kind].p * e.intensity,
			a: acc.a + OCC[e.kind].a * e.intensity,
			d: acc.d + OCC[e.kind].d * e.intensity,
		}),
		{ p: 0, a: 0, d: 0 },
	);
	return {
		at: { p: sum.p / total, a: sum.a / total, d: sum.d / total },
		intensity: Math.min(1, total),
	};
}

export function longing(apartMs: number, closeness: number, traits: Traits): number {
	const apart = apartMs ** 2;
	return Math.min(1, (closeness * traits.negativeGain * apart) / (apart + LONGING_HALF_MS ** 2));
}

export function advanceAffect(
	affect: Affect,
	traits: Traits,
	from: number,
	now: number,
	gaussian: () => number,
	contagion: number,
	longingAt: (t: number) => number,
): Affect {
	let mood = affect.mood;
	let emotions = affect.emotions;
	let momentum = affect.momentum;
	let stress = affect.stress;
	const theta = Math.LN2 / traits.moodHalfLifeMin;
	for (let t = from; t < now;) {
		const step = Math.min(5 * MINUTE, now - t);
		const minutes = step / MINUTE;
		const home = effectiveHome(traits, momentum, contagion);
		const center = emotionCenter(emotions);
		if (center) {
			const reach = MOOD_REACH * center.intensity;
			const target = clampPad({
				p: home.p + center.at.p * reach,
				a: home.a + center.at.a * reach,
				d: home.d + center.at.d * reach,
			});
			const toward = { p: target.p - mood.p, a: target.a - mood.a, d: target.d - mood.d };
			const length = norm(toward);
			if (length > 0) {
				const move = Math.min(
					(Math.sqrt(3) / MOOD_CHANGE_MIN) * center.intensity * minutes,
					length,
				);
				mood = clampPad({
					p: mood.p + (toward.p / length) * move,
					a: mood.a + (toward.a / length) * move,
					d: mood.d + (toward.d / length) * move,
				});
			}
		}
		const pull = 1 - Math.exp(-theta * minutes);
		const noise = traits.moodVariability * Math.sqrt(minutes / 60);
		mood = clampPad({
			p: mood.p + (home.p - mood.p) * pull + noise * gaussian(),
			a: mood.a + (home.a - mood.a) * pull + noise * gaussian(),
			d: mood.d + (home.d - mood.d) * pull + noise * gaussian(),
		});
		const load = Math.max(0, -mood.p) * ((mood.a + 1) / 2);
		const keep = Math.exp(-minutes / STRESS_TAU_MIN);
		stress = stress * keep + load * (1 - keep);
		t += step;
		const missing = longingAt(t);
		momentum = fadeMomentum(momentum, -missing, step);
		const lasting = emotions
			.map((e) => ({
				...e,
				intensity: e.intensity * decay(step, traits.emotionHalfLifeMin * e.persistence),
			}))
			.filter((e) => e.intensity >= FAINT);
		if (missing >= FAINT && !lasting.some((e) => e.kind === "longing" && e.intensity >= missing))
			emotions = [
				...lasting.filter((e) => e.kind !== "longing"),
				{
					kind: "longing",
					intensity: missing,
					cause: "有一阵子没和ta说上话了",
					at: t,
					persistence: PERSISTENCE.longing,
				},
			];
		else emotions = lasting;
	}
	return { mood, emotions, momentum, stress };
}

export type MoodWord =
	| "exuberant"
	| "dependent"
	| "relaxed"
	| "docile"
	| "bored"
	| "disdainful"
	| "anxious"
	| "hostile";

type Sign = "+" | "-";

const OCTANTS: Record<`${Sign}${Sign}${Sign}`, MoodWord> = {
	"+++": "exuberant",
	"++-": "dependent",
	"+-+": "relaxed",
	"+--": "docile",
	"---": "bored",
	"--+": "disdainful",
	"-+-": "anxious",
	"-++": "hostile",
};

const sign = (x: number): Sign => (x >= 0 ? "+" : "-");

export type Strength = "neutral" | "slightly" | "moderately" | "fully";

export function moodOctant(mood: Pad): {
	word: MoodWord;
	strength: Strength;
} {
	const ratio = norm(mood) / Math.sqrt(3);
	const strength =
		ratio < 0.08 ? "neutral" : ratio < 1 / 3 ? "slightly" : ratio < 2 / 3 ? "moderately" : "fully";
	return { word: OCTANTS[`${sign(mood.p)}${sign(mood.a)}${sign(mood.d)}`], strength };
}

export function dominantEmotion(emotions: ActiveEmotion[]): ActiveEmotion | null {
	return emotions.reduce<ActiveEmotion | null>(
		(best, e) => (!best || e.intensity > best.intensity ? e : best),
		null,
	);
}
