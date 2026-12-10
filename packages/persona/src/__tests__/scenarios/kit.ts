import type { Appraisal } from "../../affect";
import { functionStack, type CognitiveFunction, type Character, type Ocean } from "../../character";
import type { Perception } from "../../user";
import { simulate, type Run, type Sample, type SimEvent } from "../../simulate";

export type Played = Run & { at(t: number): Sample };
import { character as base } from "../fixture";

export const HOUR = 3_600_000;
export const MIN = 60_000;

export const at = (day: number, hh: number, mm = 0) => Date.UTC(2026, 11, 7 + day, hh - 8, mm);

export function persona(
	name: string,
	ocean: Partial<Ocean>,
	functions?: [CognitiveFunction, CognitiveFunction],
): Character {
	return {
		...base,
		name,
		ocean: { ...base.ocean, ...ocean },
		...(functions ? functionStack(...functions) : {}),
	};
}

export const xiaoman = base;
export const anxious = persona("阿焦", { N: 0.85, E: 0.3 });
export const steady = persona("阿稳", { N: 0.15 });
export const sunny = persona("小太阳", { E: 0.9, N: 0.3, O: 0.6 }, ["Se", "Fi"]);
export const loner = persona("独处者", { E: 0.1, A: 0.4 }, ["Ti", "Ne"]);
export const warm = persona("暖暖", { A: 0.95 });
export const cool = persona("冷冷", { A: 0.15 });

export function says(
	time: number,
	text: string,
	extra: { notice?: Omit<Perception, "at">; appraise?: Appraisal; reply?: boolean } = {},
): SimEvent[] {
	const events: SimEvent[] = [{ at: time, user: text }];
	if (extra.notice) events.push({ at: time, notice: extra.notice });
	if (extra.appraise) events.push({ at: time, appraise: extra.appraise });
	if (extra.reply !== false) events.push({ at: time + MIN, companion: "…" });
	return events;
}

export function routine(days: number[], hours: number[] = [20, 21, 22]): SimEvent[] {
	return days.flatMap((d) =>
		hours.flatMap((h) => says(at(d, h), "今天还行，吃了火锅，有点撑", { reply: true })),
	);
}

export function heartbeats(
	fromDay: number,
	toDay: number,
	hours: number[] = [9, 11, 13, 15, 17, 19, 21, 23],
): SimEvent[] {
	const out: SimEvent[] = [];
	for (let d = fromDay; d <= toDay; d++)
		for (const h of hours) out.push({ at: at(d, h, 30), heartbeat: true });
	return out;
}

export function run(
	character: Character,
	start: number,
	end: number,
	events: SimEvent[],
	seed = 7,
): Played {
	const result = simulate({ character, start, end, events, seed, everyMs: 5 * MIN });
	return {
		...result,
		at(t) {
			const sample = result.samples.find((s) => s.at >= t);
			if (!sample) throw new RangeError(`No sample at or after ${t}`);
			return sample;
		},
	};
}

export const peak = (
	samples: Sample[],
	key: "stress" | "a" | "p",
	from: number,
	to: number,
	pick: "max" | "min" = "max",
) => {
	const values = samples.filter((s) => s.at >= from && s.at <= to).map((s) => s[key]);
	return pick === "max" ? Math.max(...values) : Math.min(...values);
};
