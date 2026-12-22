import type { Traits } from "./traits";

export interface Momentum {
	v: number;
	h: number;
}

export const ETA_V = 0.1;
export const ETA_H = 0.1;
const FADE_HALF_LIFE_H = 36;

export const momentumMood = (m: Momentum) => Math.tanh(m.h);

export function fadeMomentum(m: Momentum, toward: number, elapsedMs: number): Momentum {
	const keep = Math.pow(0.5, elapsedMs / 3_600_000 / FADE_HALF_LIFE_H);
	return { ...m, h: toward + (m.h - toward) * keep };
}

export function experience(
	m: Momentum,
	reward: number,
	traits: Traits,
): { momentum: Momentum; delta: number } {
	const perceived = reward + traits.moodBias * momentumMood(m);
	const delta = perceived - m.v;
	return { momentum: { v: m.v + ETA_V * delta, h: m.h + ETA_H * (delta - m.h) }, delta };
}
