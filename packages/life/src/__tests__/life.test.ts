import { nodeSql, toolNamed } from "@my-agent/core/testing";
import { describe, expect, it } from "vite-plus/test";
import { createLife } from "../index";

const MINUTE = 60_000;
const DAY = 1440 * MINUTE;
const MIDNIGHT = Date.UTC(2026, 11, 1, -8);

function setup(rolls: number[]) {
	let now = MIDNIGHT + 4 * 60 * MINUTE;
	const life = createLife({
		sql: nodeSql(),
		clock: () => now,
		timezone: "Asia/Shanghai",
		random: () => {
			const roll = rolls.shift();
			if (typeof roll !== "number") throw new Error("out of rolls");
			return roll;
		},
	});
	const tool = (name: string) => toolNamed(life.tools, name);
	return {
		life,
		tool,
		at: (hhmm: string, day: number) =>
			(now =
				MIDNIGHT + day * DAY + (Number(hhmm.slice(0, 2)) * 60 + Number(hhmm.slice(3))) * MINUTE),
	};
}

const blocks: {
	start: string;
	end: string;
	what: string;
	place: string;
	phone: "free" | "glance" | "away";
}[] = [
	{ start: "10:00", end: "12:00", what: "上课", place: "教室", phone: "away" },
	{ start: "14:00", end: "16:00", what: "画分镜", place: "图书馆", phone: "glance" },
	{ start: "18:00", end: "19:00", what: "散步", place: "河边", phone: "free" },
];

describe("life", () => {
	it("plan and prompt", async () => {
		const { life, tool, at } = setup([0, 0.9, 0, 0.9, 0, 0.9]);
		expect(life.brief()).toContain("今天还没有安排");
		expect(await tool("plan_day").execute({ blocks })).toBe("planned 3 things for 2026-12-01");
		at("15:00", 0);
		expect(life.brief()).toContain("现在：14:00–16:00 画分镜（图书馆，偶尔看手机）");
		expect(life.brief()).toContain("接下来：18:00–19:00 散步（河边）");
		at("13:00", 0);
		expect(life.brief()).toContain("现在：空闲");
		at("17:50", 0);
		expect(life.brief()).toContain("10 分钟后要去散步");
	});

	it("delay", async () => {
		const { life, tool, at } = setup([0, 0.9, 0, 0.9, 0, 0.9, 0.5, 0.5, 0.5]);
		await tool("plan_day").execute({ blocks });
		at("10:30", 0);
		expect(life.delay(false)).toBe(40 * MINUTE);
		at("11:50", 0);
		expect(life.delay(false)).toBe(10 * MINUTE);
		at("15:00", 0);
		expect(life.delay(false)).toBe(9 * MINUTE);
		expect(life.delay(true)).toBe(0);
		at("18:30", 0);
		expect(life.delay(false)).toBe(0);
		at("13:00", 0);
		expect(life.delay(false)).toBe(0);
	});

	it("past midnight", async () => {
		const { life, tool, at } = setup([0, 0.9, 0, 0.9, 0, 0.9]);
		await tool("plan_day").execute({
			blocks: [
				...blocks.slice(0, 2),
				{ start: "23:30", end: "00:45", what: "打游戏", place: "家", phone: "away" },
			],
		});
		at("23:00", 0);
		expect(life.away()).toBe(false);
		at("00:30", 1);
		expect(life.away()).toBe(true);
		expect(life.due()).toBe(false);
		expect(life.brief()).toContain("现在：23:30–00:45 打游戏");
		at("04:00", 1);
		expect(life.brief()).toContain("今天还没有安排");
	});

	it("rejects overlapping blocks", async () => {
		const { tool } = setup([]);
		await expect(
			tool("plan_day").execute({
				blocks: [
					{ start: "10:00", end: "12:00", what: "上课", place: "教室", phone: "away" },
					{ start: "11:00", end: "16:00", what: "画分镜", place: "图书馆", phone: "glance" },
					{ start: "18:00", end: "19:00", what: "散步", place: "河边", phone: "free" },
				],
			}),
		).rejects.toThrow("in order");
	});

	it("surprise", async () => {
		const { life, tool, at } = setup([0, 0.9, 0.5, 0.1, 0, 0.9]);
		await tool("plan_day").execute({ blocks });
		at("14:30", 0);
		expect(life.happen()).toBeNull();
		at("15:00", 0);
		const surprise = life.happen();
		expect(surprise).toContain("画分镜（图书馆）的时候，发生了一件你没料到的事");
		expect(surprise).not.toContain("（最近：");
		expect(surprise).toContain("appraise");
		expect(surprise).toContain("想跟ta说就用 send 说");
		expect(surprise).not.toContain("不用 send");
		expect(life.happen()).toBeNull();
		await tool("note_day").execute({ text: "橘猫跟着我进了图书馆" });
		expect(life.brief()).toContain("15:00 橘猫跟着我进了图书馆");
	});

	it("plans the day once it starts", async () => {
		const { life, tool, at } = setup([0, 0.9, 0, 0.9, 0, 0.9, 0, 0.9, 0, 0.9, 0, 0.9]);
		at("03:00", 0);
		expect(life.due()).toBe(false);
		at("04:00", 0);
		expect(life.due()).toBe(true);
		await tool("plan_day").execute({ blocks });
		expect(life.due()).toBe(false);
		at("15:00", 1);
		expect(life.due()).toBe(true);
	});

	it("plan shows the past and what is going on", async () => {
		const { life, tool, at } = setup([0, 0.9, 0, 0.9, 0, 0.9]);
		await tool("plan_day").execute({ blocks });
		await tool("take_up").execute({ what: "打通新出的解谜游戏" });
		at("20:00", 0);
		await tool("note_day").execute({ text: "在河边看到了白鹭" });
		at("04:00", 1);
		const plan = life.plan("宁波：现在晴 8°C");
		expect(plan).toContain("今天是2026年12月2日星期三，现在 04:00，宁波：现在晴 8°C");
		expect(plan).toContain("2026-12-01：10:00–12:00 上课（教室，手机收着）");
		expect(plan).toContain("在河边看到了白鹭");
		expect(plan).toContain("#1 打通新出的解谜游戏（2026-12-01 起）");
		expect(life.plan(null)).toContain("现在 04:00。）");
		expect(plan).toContain("plan_day");
	});

	it("takes up and puts down things that run over days", async () => {
		const { life, tool } = setup([]);
		for (const what of ["打游戏", "做个小网页", "追剧"]) await tool("take_up").execute({ what });
		await expect(tool("take_up").execute({ what: "学吉他" })).rejects.toThrow("put one down");
		expect(life.prompt()).toContain("这阵子在做的事：#1 打游戏（2026-12-01 起）");
		expect(await tool("put_down").execute({ id: 1 })).toBe("put down");
		await expect(tool("put_down").execute({ id: 1 })).rejects.toThrow("Nothing going");
		expect(life.prompt()).not.toContain("打游戏");
		expect(life.plan(null)).toContain("#1 打游戏（2026-12-01 起，2026-12-01 收尾）");
		expect(await tool("take_up").execute({ what: "学吉他" })).toBe("taken up");
	});
});
