import type { Notice } from "@my-agent/events";
import { createLife } from "@my-agent/life";
import { createMemory, type Nowledge } from "@my-agent/memory";
import { createPersona } from "@my-agent/persona";
import { createPlans } from "@my-agent/plans";
import { nodeSql } from "@my-agent/core/testing";
import { afterEach, beforeEach, describe, expect, it, vi } from "vite-plus/test";
import character from "#companion/character.md?raw";
import { createRhythm } from "#companion/rhythm";

const MINUTE = 60_000;
const NOON = Date.UTC(2026, 11, 1, 4);
const DAWN = Date.UTC(2026, 11, 1, 20);

const nowledge: Nowledge = {
	search: async () => [],
	labeled: async () => [],
	add: async () => {},
	revise: async () => {},
	supersede: async () => {},
	syncThread: async () => {},
	readThread: async () => "",
};

function setup() {
	const sql = nodeSql();
	const timezone = "Asia/Shanghai";
	const persona = createPersona({
		character: character.replace(/^city:.*\n/m, ""),
		theirs: null,
		store: { load: async () => null, save: async () => {} },
		decide: null,
		say: async () => {},
		room: () => "chat",
		clock: Date.now,
		random: () => 0.5,
	});
	const memory = createMemory({
		sql,
		clock: Date.now,
		timezone,
		nowledge,
		source: "test",
		decide: null,
	});
	const plans = createPlans({
		sql,
		clock: Date.now,
		timezone,
		theirs: timezone,
		decide: null,
		wake: async () => {},
	});
	const life = createLife({ sql, clock: Date.now, timezone, random: () => 0.5 });
	const arrived: { notices: Notice[]; wake: boolean }[] = [];
	const calls: string[] = [];
	const rhythm = createRhythm({
		persona,
		memory,
		plans,
		life,
		arrive: async (notices, wake) => void arrived.push({ notices, wake }),
		tick: async () => void calls.push("tick"),
		resume: async () => void calls.push("resume"),
	});
	return { rhythm, memory, arrived, calls };
}

beforeEach(() => vi.useFakeTimers({ now: NOON, toFake: ["Date"] }));
afterEach(() => vi.useRealTimers());

describe("rhythm", () => {
	it("arm", () => {
		const { rhythm } = setup();
		expect(rhythm.arm(NOON)).toEqual([
			{ id: "heartbeat", fn: "heartbeat", time: NOON + 15 * MINUTE },
			{ id: "night", fn: "night", time: DAWN },
		]);
	});

	it("quiet night", async () => {
		const { rhythm, arrived } = setup();
		vi.setSystemTime(DAWN);
		expect(await rhythm.night()).toEqual({ rescheduleAt: DAWN + 1440 * MINUTE });
		expect(arrived).toEqual([]);
	});

	it("night dreams after the diary", async () => {
		const { rhythm, memory, arrived } = setup();
		memory.log({ id: "telegram:1", role: "user", text: "晚安", at: NOON });
		vi.setSystemTime(DAWN);
		await rhythm.night();
		expect(arrived).toEqual([
			{
				wake: true,
				notices: [
					{
						id: `night:${DAWN}`,
						at: DAWN,
						quiet: true,
						text: expect.stringMatching(/write_diary[\s\S]*review_memories[\s\S]*reflect/),
					},
				],
			},
		]);
	});

	it("heartbeat plans her day", async () => {
		const { rhythm, arrived, calls } = setup();
		expect(await rhythm.heartbeat()).toEqual({ rescheduleAt: NOON + 15 * MINUTE });
		expect(calls).toEqual(["tick", "resume"]);
		expect(arrived[0]?.notices[0]).toMatchObject({ id: `plan:${NOON}`, quiet: true });
	});

	it("nothing planned", async () => {
		const { rhythm, arrived } = setup();
		await rhythm.plan();
		expect(arrived).toEqual([]);
	});
});
