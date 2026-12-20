import type { Decide } from "@my-agent/decide";
import { nodeSql, toolNamed } from "@my-agent/core/testing";
import { describe, expect, it } from "vite-plus/test";
import { createPlans } from "../index";

const HOUR = 3_600_000;
const DAY = 24 * HOUR;
const START = Date.UTC(2026, 11, 1);

function setup(decide: Decide | null) {
	let now = START;
	const woken: (number | null)[] = [];
	const agenda = createPlans({
		sql: nodeSql(),
		clock: () => now,
		timezone: "Asia/Shanghai",
		theirs: "Asia/Shanghai",
		wake: async (at) => {
			woken.push(at);
		},
		decide,
	});
	const tool = (name: string) => toolNamed(agenda.tools, name);
	return { agenda, tool, woken, set: (at: number) => (now = at) };
}

const mentions =
	(timed: number, worry: number): Decide =>
	async () => ({ timed: { type: "noul", noul: timed }, worry: { type: "noul", noul: worry } });

describe("his", () => {
	it("reminds in stages", async () => {
		const { agenda, tool, woken, set } = setup(null);
		const due = START + 10 * DAY;
		await tool("track").execute({ what: "CW2", at: new Date(due).toISOString() });
		expect(woken.at(-1)).toBe(due - 7 * DAY);
		expect(await agenda.due()).toBeNull();
		set(due - 7 * DAY);
		expect(await agenda.due()).toContain("CW2：");
		expect(woken.at(-1)).toBe(due - 3 * DAY);
		set(due - 2 * HOUR);
		expect(await agenda.due()).toContain("还有 2 小时");
		expect(woken.at(-1)).toBe(due + HOUR);
		set(due + HOUR);
		expect(await agenda.due()).toContain("CW2：已经过了");
		expect(woken.at(-1)).toBeNull();
		expect(await tool("list_agenda").execute({})).toBe("nothing tracked");
	});

	it("starts at the next stage", async () => {
		const { tool, woken } = setup(null);
		const due = START + 2 * DAY;
		await tool("track").execute({ what: "面试", at: new Date(due).toISOString() });
		expect(woken.at(-1)).toBe(due - DAY);
	});

	it("finish", async () => {
		const { agenda, tool, woken } = setup(null);
		await tool("track").execute({ what: "考试", at: new Date(START + 3 * DAY).toISOString() });
		expect(agenda.brief()).toContain("考试");
		expect(await tool("finish").execute({ id: 1 })).toBe("1 finished");
		expect(woken.at(-1)).toBeNull();
		expect(agenda.brief()).toContain("（一周内没有）");
	});

	it("rejects what is over", async () => {
		const { tool } = setup(null);
		await expect(
			tool("track").execute({ what: "x", at: new Date(START - 2 * HOUR).toISOString() }),
		).rejects.toThrow("already over");
	});

	it("weigh", async () => {
		const { agenda } = setup(mentions(0.9, 0.1));
		await agenda.weigh("周五交 cw");
		const told = agenda.brief();
		expect(told).toContain("用 track 记下");
		expect(told).not.toContain("follow_up");
		expect(agenda.brief()).not.toContain("记下");
		const worried = setup(mentions(0.1, 0.9)).agenda;
		await worried.weigh("跟室友吵架了");
		expect(worried.brief()).toContain("用 follow_up 记下");
		const quiet = setup(mentions(0.1, 0.1)).agenda;
		await quiet.weigh("晚安");
		expect(quiet.brief()).not.toContain("记下");
	});

	it("lists both kinds, past ones too, and stops at thirty", async () => {
		const { agenda, tool, set } = setup(null);
		await tool("follow_up").execute({ what: "感冒了" });
		await tool("track").execute({ what: "CW2", at: new Date(START + 2 * HOUR).toISOString() });
		expect(await tool("list_agenda").execute({})).toBe(
			"[1] 惦记着：感冒了\n[2] 2026年12月1日星期二 10:00（还有 2 小时）：CW2",
		);
		set(START + 3 * HOUR);
		expect(await tool("list_agenda").execute({})).toContain("（已经过了）：CW2");
		for (let i = 0; i < 28; i++) await tool("follow_up").execute({ what: `事${i}` });
		await expect(tool("follow_up").execute({ what: "再一件" })).rejects.toThrow(
			"At most 30 tracked things",
		);
		await agenda.weigh("没有 Jev 时什么也不判断");
		expect(agenda.brief()).not.toContain("记下");
	});

	it("follows up a day later", async () => {
		const { agenda, tool, woken, set } = setup(null);
		await tool("follow_up").execute({ what: "和室友吵架了" });
		expect(woken.at(-1)).toBe(START + DAY);
		expect(agenda.brief()).toContain("惦记着：和室友吵架了");
		set(START + DAY);
		expect(await agenda.due()).toContain("和室友吵架了：ta昨天说起的");
		expect(woken.at(-1)).toBeNull();
		expect(await tool("list_agenda").execute({})).toBe("nothing tracked");
	});
});
