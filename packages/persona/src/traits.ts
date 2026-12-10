import type { Ocean } from "./character";

export interface Pad {
	p: number;
	a: number;
	d: number;
}

export interface Traits {
	home: Pad;
	moodHalfLifeMin: number;
	moodVariability: number;
	negativeGain: number;
	emotionHalfLifeMin: number;
	driveGrowth: { connection: number; curiosity: number; expression: number };
	socialCost: number;
	proactiveChance: number;
	moodBias: number;
	bas: number;
	bis: number;
	contagion: number;
}

const round = (n: number) => Math.round(n * 1000) / 1000;
const centred = (t: number) => 2 * t - 1;

export function homeMood({ O, C, E, A, N }: Ocean): Pad {
	const [o, c, e, a, s] = [centred(O), centred(C), centred(E), centred(A), -centred(N)];
	const clamp = (n: number) => round(Math.max(-1, Math.min(1, n)));
	return {
		p: clamp(0.21 * e + 0.59 * a + 0.19 * s),
		a: clamp(0.15 * o + 0.3 * a - 0.57 * s),
		d: clamp(0.25 * o + 0.17 * c + 0.6 * e - 0.32 * a),
	};
}

export function deriveTraits(ocean: Ocean): Traits {
	const { O, E, N } = ocean;
	return {
		home: homeMood(ocean),
		moodHalfLifeMin: round(120 + 360 * N),
		moodVariability: round(0.03 + 0.12 * N),
		negativeGain: round(0.7 + 0.6 * N),
		emotionHalfLifeMin: round(30 + 60 * N),
		driveGrowth: {
			connection: round(0.04 + 0.08 * E),
			curiosity: round(0.02 + 0.06 * O),
			expression: round(0.02 + 0.04 * E),
		},
		socialCost: round(1.5 * (1.4 - 0.8 * E)),
		proactiveChance: round(0.1 + 0.2 * E),
		moodBias: round(0.4 * N),
		bas: round(0.5 + 0.5 * E),
		bis: round(0.5 + 0.5 * N),
		contagion: round(0.05 + 0.15 * ocean.A),
	};
}
