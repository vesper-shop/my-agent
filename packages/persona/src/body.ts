import { MINUTE, minutesOf, zone } from "@my-agent/core";
import type { Character } from "./character";
import type { Traits } from "./traits";

const RISE_H = 18.2;
const FALL_H = 4.2;

export interface Body {
	social: number;
	at: number;
	sleepUntil: number | null;
}

export type Alertness = "awake" | "tired" | "sleepy" | "asleep";

export const resting = (a: Alertness) => a === "asleep" || a === "sleepy";

function window(character: Character) {
	const wake = minutesOf(character.schedule.wake);
	const sleep = minutesOf(character.schedule.sleep);
	return {
		wake,
		sleep,
		awakeMin: (sleep - wake + 1440) % 1440,
		asleepMin: (wake - sleep + 1440) % 1440,
	};
}

export function sleepPressure(character: Character, now: number): number {
	const { wake, awakeMin, asleepMin } = window(character);
	const fall = Math.exp(-asleepMin / 60 / FALL_H);
	const rise = Math.exp(-awakeMin / 60 / RISE_H);
	const atWake = (fall * (1 - rise)) / (1 - fall * rise);
	const atBed = 1 - (1 - atWake) * rise;
	const sinceWake = (zone(character.timezone).minutes(now) - wake + 1440) % 1440;
	if (sinceWake < awakeMin) return 1 - (1 - atWake) * Math.exp(-sinceWake / 60 / RISE_H);
	return atBed * Math.exp(-(sinceWake - awakeMin) / 60 / FALL_H);
}

export function circadian(character: Character, now: number): number {
	const peak = minutesOf(character.schedule.wake) + 600;
	const t = zone(character.timezone).minutes(now);
	return Math.cos((2 * Math.PI * (t - peak)) / 1440);
}

function asleepBySchedule(character: Character, now: number): boolean {
	const { wake, awakeMin } = window(character);
	return (zone(character.timezone).minutes(now) - wake + 1440) % 1440 >= awakeMin;
}

export function advanceBody(body: Body, now: number): Body {
	const minutes = Math.max(0, now - body.at) / MINUTE;
	return {
		social: body.social * Math.pow(0.5, minutes / SOCIAL_HALF_LIFE_MIN),
		at: now,
		sleepUntil: body.sleepUntil !== null && body.sleepUntil > now ? body.sleepUntil : null,
	};
}

const SOCIAL_HALF_LIFE_MIN = 120;
const SOCIAL_MAX = 25;

export function spend(body: Body, traits: Traits, caring: boolean): Body {
	const cost = traits.socialCost * (caring ? 1.5 : 1);
	return { ...body, social: Math.min(SOCIAL_MAX, body.social + cost) };
}

export function tiredness(body: Body, character: Character, now: number): number {
	const s = sleepPressure(character, now);
	const c = circadian(character, now);
	const value = 100 * (s - 0.2 * c - 0.1) + body.social;
	return Math.round(Math.max(0, Math.min(100, value)));
}

export function alertness(body: Body, character: Character, now: number): Alertness {
	if ((body.sleepUntil !== null && body.sleepUntil > now) || asleepBySchedule(character, now))
		return "asleep";
	const value = tiredness(body, character, now);
	return value >= 75 ? "asleep" : value >= 55 ? "sleepy" : value >= 35 ? "tired" : "awake";
}
