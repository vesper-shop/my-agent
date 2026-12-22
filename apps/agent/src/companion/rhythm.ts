import type { Life } from "@my-agent/life";
import { recall, type Memory } from "@my-agent/memory";
import type { Plans } from "@my-agent/plans";
import type { Persona } from "@my-agent/persona";
import { DAWN, MINUTE, zone } from "@my-agent/core";
import { outlook } from "@my-agent/world";
import type { Arrive } from "#companion/sources";

const HEARTBEAT_MS = 15 * MINUTE;

export interface RhythmOptions {
	persona: Persona;
	memory: Memory;
	plans: Plans;
	life: Life;
	arrive: Arrive;
	tick: () => Promise<void>;
	resume: () => Promise<void>;
}

export function createRhythm({
	persona,
	memory,
	plans,
	life,
	arrive,
	tick,
	resume,
}: RhythmOptions) {
	const nextNight = (now: number) => {
		const minutes = zone(persona.character.timezone).minutes(now);
		return now + ((DAWN - minutes + 1440) % 1440) * MINUTE;
	};
	async function weather() {
		const { city } = persona.character;
		if (city === null) return null;
		const reading = await outlook(city);
		if (reading === null) throw new Error(`Unknown city ${city}`);
		return reading;
	}
	async function due(kind: string, reading: Promise<string | null>) {
		const prompt = await reading;
		if (!prompt) return;
		const now = Date.now();
		await arrive([{ id: `${kind}:${now}`, text: prompt, at: now }]);
	}

	return {
		arm: (now: number) => [
			{ id: "heartbeat", fn: "heartbeat", time: now + HEARTBEAT_MS },
			{ id: "night", fn: "night", time: nextNight(now) },
		],
		async heartbeat() {
			const now = Date.now();
			await tick();
			await resume();
			if (life.due()) {
				const plan = life.plan(await weather());
				await arrive([{ id: `plan:${now}`, text: plan, at: now }]);
			}
			const surprise = life.happen();
			if (surprise) await arrive([{ id: `life:${now}`, text: surprise, at: now }]);
			const beat = await persona.heartbeat(life.away());
			if (!beat.act) console.info("Heartbeat held", beat.reason);
			else {
				const diary = beat.safety ? null : memory.reminisce();
				await arrive([
					{ id: `heartbeat:${now}`, text: beat.prompt, at: now },
					...(diary === null ? [] : [{ id: `diary:${now}`, text: recall(diary), at: now }]),
				]);
			}
			return { rescheduleAt: now + HEARTBEAT_MS };
		},
		async night() {
			const now = Date.now();
			const diary = await memory.nightly();
			if (diary)
				await arrive([
					{
						id: `night:${now}`,
						text: `${diary}\n然后用 reflect 回顾这几天你们的关系，和你自己的变化。`,
						at: now,
					},
				]);
			return { rescheduleAt: nextNight(now + MINUTE) };
		},
		plan: () => due("plan", plans.due()),
	};
}

const SHARE_FROM = 10 * 60;
const SHARE_SPAN = 12 * 60;

export const sharing = (day: string) =>
	SHARE_FROM +
	(Array.from(day).reduce((h, c) => (h * 31 + c.charCodeAt(0)) % 100_003, 7) % SHARE_SPAN);
