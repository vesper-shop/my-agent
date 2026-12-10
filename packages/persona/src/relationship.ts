import { DAY } from "@my-agent/core";
export interface Relationship {
	intimacy: number;
	trust: number;
	reflected: string | null;
	lastContact: number;
}

export type Stage = "orientation" | "exploratory" | "affective" | "stable";

export const DAILY_GAIN = 0.03;
export const DAILY_LOSS = 0.15;
const clamp01 = (n: number) => Math.min(1, Math.max(0, n));

export function newRelationship(
	now: number,
	bond: { intimacy: number; trust: number },
): Relationship {
	return { ...bond, reflected: null, lastContact: now };
}

export function stage(r: Relationship): Stage {
	return r.intimacy < 0.25
		? "orientation"
		: r.intimacy < 0.5
			? "exploratory"
			: r.intimacy < 0.75
				? "affective"
				: "stable";
}

export function develop(
	r: Relationship,
	change: { closer: number; trust: number },
	day: string,
): Relationship {
	const step = (x: number) => x * (x > 0 ? DAILY_GAIN : DAILY_LOSS);
	return {
		...r,
		intimacy: clamp01(r.intimacy + step(change.closer)),
		trust: clamp01(r.trust + step(change.trust)),
		reflected: day,
	};
}

export function cool(r: Relationship, now: number): Relationship {
	const quietDays = (now - r.lastContact) / DAY - 7;
	if (quietDays <= 0) return r;
	return { ...r, intimacy: clamp01(r.intimacy - 0.002 * quietDays), lastContact: now - 7 * DAY };
}

export function contact(r: Relationship, now: number): Relationship {
	return { ...cool(r, now), lastContact: now };
}
