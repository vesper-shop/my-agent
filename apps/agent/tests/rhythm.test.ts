import type { Notice } from "@my-agent/events";
import { createLife } from "@my-agent/life";
import { createMemory, type Nowledge } from "@my-agent/memory";
import { createPersona } from "@my-agent/persona";
import { createPlans } from "@my-agent/plans";
import { nodeSql, toolNamed } from "@my-agent/core/testing";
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

function setup({ city = false, roll = 0.5, draw = 0.5 } = {}) {
	const sql = nodeSql();
	const timezone = "Asia/Shanghai";
	const persona = createPersona({
		character: city ? character : character.replace(/^city:.*\n/m, ""),
		theirs: null,
		store: { load: async () => null, save: async () => {} },
		decide: null,
		say: async () => {},
		room: () => "chat",
		clock: Date.now,
		random: () => draw,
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
	const life = createLife({ sql, clock: Date.now, timezone, random: () => roll });
	const arrived: { notices: Notice[] }[] = [];
	const calls: string[] = [];
	const rhythm = createRhythm({
		persona,
		memory,
		plans,
		life,
		arrive: async (notices) => void arrived.push({ notices }),
		tick: async () => void calls.push("tick"),
		resume: async () => void calls.push("resume"),
	});
	return { rhythm, memory, plans, life, arrived, calls };
}

beforeEach(() => vi.useFakeTimers({ now: NOON, toFake: ["Date"] }));
afterEach(() => {
	vi.useRealTimers();
	vi.unstubAllGlobals();
});

function weather(found: boolean) {
	vi.stubGlobal("fetch", async (input: string | URL | Request) => {
		const { pathname } = new URL(new Request(input).url);
		if (pathname === "/v1/search")
			return Response.json(
				found
					? {
							results: [
								{
									name: "宁波",
									latitude: 29.9,
									longitude: 121.5,
									timezone: "Asia/Shanghai",
									country: "中国",
									admin1: "浙江",
								},
							],
						}
					: { generationtime_ms: 0.1 },
			);
		return Response.json({
			current: { temperature_2m: 13, apparent_temperature: 11.6, weather_code: 1 },
			daily: {
				temperature_2m_max: [15, 12],
				temperature_2m_min: [11, 9],
				precipitation_probability_max: [10, 20],
				weather_code: [1, 3],
			},
		});
	});
}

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
		memory.log({ id: "telegram:1", role: "user", from: null, text: "晚安", at: NOON });
		vi.setSystemTime(DAWN);
		await rhythm.night();
		expect(arrived).toEqual([
			{
				notices: [
					{
						id: `night:${DAWN}`,
						at: DAWN,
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
		expect(arrived[0]?.notices[0]).toMatchObject({ id: `plan:${NOON}` });
	});

	it("old diary", async () => {
		const { rhythm, memory, arrived } = setup({ roll: 0.9, draw: 0 });
		await toolNamed(memory.tools, "write_diary").execute({
			day: "2026-11-24",
			text: "一起看了初雪",
			importance: 0.5,
		});
		await rhythm.heartbeat();
		vi.setSystemTime(NOON + 480 * MINUTE);
		await rhythm.heartbeat();
		expect(arrived.at(-1)).toMatchObject({
			notices: [{}, { text: expect.stringContaining("一起看了初雪") }],
		});
	});

	it("nothing planned", async () => {
		const { rhythm, arrived } = setup();
		await rhythm.plan();
		expect(arrived).toEqual([]);
	});

	it("plans her day with the weather of her city", async () => {
		weather(true);
		const { rhythm, arrived } = setup({ city: true });
		await rhythm.heartbeat();
		expect(arrived[0]).toEqual({
			notices: [
				expect.objectContaining({ text: expect.stringContaining("宁波，浙江，中国：现在") }),
			],
		});
	});

	it("fails on a city the weather service does not know", async () => {
		weather(false);
		const { rhythm } = setup({ city: true });
		await expect(rhythm.heartbeat()).rejects.toThrow("Unknown city 宁波");
	});

	it("holds the heartbeat while she sleeps", async () => {
		const { rhythm, arrived } = setup();
		vi.setSystemTime(DAWN);
		await rhythm.heartbeat();
		expect(arrived.map(({ notices }) => notices.map((n) => n.id.split(":")[0]))).toEqual([
			["plan"],
		]);
	});

	it("wakes her for a promise that falls due", async () => {
		const { rhythm, plans, arrived } = setup();
		const at = new Date(NOON + 30 * MINUTE).toISOString();
		await toolNamed(plans.tools, "schedule").execute({ note: "叫对方喝水", at, repeat: "once" });
		vi.setSystemTime(NOON + 31 * MINUTE);
		await rhythm.plan();
		expect(arrived).toEqual([
			{
				notices: [
					{
						id: `plan:${NOON + 31 * MINUTE}`,
						text: expect.stringContaining("叫对方喝水"),
						at: NOON + 31 * MINUTE,
					},
				],
			},
		]);
	});

	it("brings a surprise from a planned day", async () => {
		const { rhythm, life, arrived } = setup({ roll: 0.1 });
		const block = (
			start: string,
			end: string,
			what: string,
		): { start: string; end: string; what: string; place: string; phone: "free" } => ({
			start,
			end,
			what,
			place: "家",
			phone: "free",
		});
		await toolNamed(life.tools, "plan_day").execute({
			blocks: [
				block("12:10", "13:00", "午饭"),
				block("14:00", "15:00", "看书"),
				block("20:00", "21:00", "散步"),
			],
		});
		vi.setSystemTime(NOON + 20 * MINUTE);
		await rhythm.heartbeat();
		expect(arrived.map(({ notices }) => notices.map((n) => n.id.split(":")[0]))).toEqual([
			["life"],
		]);
	});
});
