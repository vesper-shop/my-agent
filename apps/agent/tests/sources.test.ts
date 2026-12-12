import type { Notice } from "@my-agent/events";
import type { Post, Story } from "@my-agent/world";
import * as v from "valibot";
import { afterEach, beforeEach, describe, expect, it, vi } from "vite-plus/test";
import { appetite, paper, reminisce, share, timeline, type Memo } from "#companion/sources";

const TZ = "Asia/Shanghai";
const LATE = Date.UTC(2026, 11, 1, 15, 30);
const EARLY = Date.UTC(2026, 11, 1, 22);

function memory() {
	const values = new Map<string, string | number | boolean>();
	const memo: Memo = {
		text: async (key) => v.parse(v.nullish(v.string(), null), values.get(key)),
		number: async (key) => v.parse(v.nullish(v.number(), null), values.get(key)),
		flag: async (key) => v.parse(v.nullish(v.boolean(), null), values.get(key)),
		put: async (key, value) => {
			values.set(key, value);
		},
	};
	return { values, memo };
}

function inbox() {
	const arrived: { notices: Notice[]; wake: boolean }[] = [];
	return {
		arrived,
		arrive: async (notices: Notice[], wake: boolean) => {
			arrived.push({ notices, wake });
		},
	};
}

const post: Post = { id: "1", author: "a", text: "hi", at: 1, reply: false, link: false };
const story: Story = { id: "s", title: "t", summary: "", source: "x", url: "https://a", at: 1 };
const notice: Notice = { id: "n", text: "seen", at: 1, quiet: true };

beforeEach(() => {
	vi.useFakeTimers();
	vi.setSystemTime(LATE);
});
afterEach(() => vi.useRealTimers());

describe("timeline", () => {
	it("reads from the stored cursor and keeps the new one", async () => {
		const { values, memo } = memory();
		const { arrived, arrive } = inbox();
		const calls: (string | null)[] = [];
		const feed = timeline({
			x: {
				timeline: async (_handles, since) => {
					calls.push(since);
					return { posts: [post], since: calls.length === 1 ? "9" : null };
				},
				status: async () => ({
					author: "a",
					text: "",
					quote: null,
					media: [],
					views: null,
					article: null,
				}),
			},
			handles: ["a", "b"],
			curious: async () => true,
			pick: async (posts) => (posts.length ? [notice] : []),
			arrive,
		});
		expect(feed).toMatchObject({ kind: "timeline", name: null });
		expect(await feed.due(LATE, memo)).toBe(true);
		await feed.read(memo);
		await feed.read(memo);
		expect(calls).toEqual([null, "9"]);
		expect(values.get("since")).toBe("9");
		expect(arrived).toEqual([
			{ notices: [notice], wake: true },
			{ notices: [notice], wake: true },
		]);
	});
});

describe("daily feeds", () => {
	it("paper runs once a local day when curious", async () => {
		const { values, memo } = memory();
		const { arrived, arrive } = inbox();
		let curious = false;
		const feed = paper({
			daily: async () => ({ stories: [story] }),
			curious: async () => curious,
			pick: async (stories) => stories.map((s) => ({ ...notice, id: s.id })),
			arrive,
			timezone: TZ,
		});
		expect(await feed.due(LATE, memo)).toBe(false);
		curious = true;
		expect(await feed.due(LATE, memo)).toBe(true);
		await feed.read(memo);
		expect(values.get("day")).toBe("2026-12-01");
		expect(await feed.due(LATE, memo)).toBe(false);
		expect(arrived).toEqual([{ notices: [{ ...notice, id: "s" }], wake: true }]);
	});

	it("reminisce recalls a diary quietly and skips days without one", async () => {
		const { memo } = memory();
		const { arrived, arrive } = inbox();
		let diary: { day: string; text: string; ago: number } | null = null;
		const feed = reminisce({
			reminisce: () => diary,
			awake: async () => true,
			arrive,
			timezone: TZ,
		});
		expect(await feed.due(LATE, memo)).toBe(true);
		await feed.read(memo);
		expect(arrived).toEqual([]);
		diary = { day: "2025-12-01", text: "snow", ago: 365 };
		await feed.read(memo);
		expect(arrived).toEqual([
			{
				notices: [
					{ id: "diary:2025-12-01", text: expect.stringContaining("snow"), at: LATE, quiet: false },
				],
				wake: false,
			},
		]);
	});

	it("share waits for its hour, open places and waking", async () => {
		const { memo } = memory();
		const { arrived, arrive } = inbox();
		let open = ["X"];
		let awake = false;
		const feed = share({
			open: () => open,
			posted: () => [],
			awake: async () => awake,
			arrive,
			timezone: TZ,
		});
		expect(await feed.due(EARLY, memo)).toBe(false);
		expect(await feed.due(LATE, memo)).toBe(false);
		awake = true;
		expect(await feed.due(LATE, memo)).toBe(true);
		await feed.read(memo);
		expect(arrived).toEqual([
			{
				notices: [
					{ id: "share:2026-12-01", text: expect.stringContaining("X"), at: LATE, quiet: true },
				],
				wake: true,
			},
		]);
		expect(arrived).toMatchObject([
			{ notices: [{ text: expect.not.stringContaining("最近发过") }] },
		]);
		open = [];
		expect(await feed.due(Date.UTC(2026, 11, 2, 15, 30), memo)).toBe(false);
		await feed.read(memo);
		expect(arrived).toHaveLength(1);
	});

	it("share shows what she posted lately", async () => {
		const { memo } = memory();
		const { arrived, arrive } = inbox();
		const feed = share({
			open: () => ["X"],
			posted: () => ["下雨天一个人去吃面", "今天下雨，喝了碗汤"],
			awake: async () => true,
			arrive,
			timezone: TZ,
		});
		await feed.read(memo);
		expect(arrived).toMatchObject([
			{
				notices: [
					{
						text: expect.stringContaining(
							"你最近发过：\n- 下雨天一个人去吃面\n- 今天下雨，喝了碗汤\n别再写同一类事",
						),
					},
				],
			},
		]);
	});
});

describe("appetite", () => {
	it("checks every three hours and tells hunger once", async () => {
		const { values, memo } = memory();
		const { arrived, arrive } = inbox();
		let hungry = true;
		const feed = appetite(
			{ id: "deepseek", food: "DeepSeek", check: async () => ({ hungry, left: "2 元" }) },
			arrive,
		);
		expect(feed).toMatchObject({ kind: "appetite", name: "deepseek" });
		expect(await feed.due(LATE, memo)).toBe(true);
		expect(values.get("at")).toBe(LATE);
		expect(await feed.due(LATE + 60_000, memo)).toBe(false);
		expect(await feed.due(LATE + 3 * 3_600_000, memo)).toBe(true);
		await feed.read(memo);
		await feed.read(memo);
		expect(arrived).toEqual([
			{
				notices: [
					{
						id: `hungry:deepseek:${LATE}`,
						text: expect.stringContaining("2 元"),
						at: LATE,
						quiet: false,
					},
				],
				wake: true,
			},
		]);
		hungry = false;
		await feed.read(memo);
		expect(values.get("hungry")).toBe(false);
		expect(arrived).toHaveLength(1);
	});
});
