import { nodeSql, toolNamed } from "@my-agent/core/testing";
import { describe, expect, it } from "vite-plus/test";
import { createPlans } from "../index";

function setup(theirs = "Asia/Shanghai", now = Date.UTC(2026, 11, 1)) {
	const sql = nodeSql();
	const woken: (number | null)[] = [];
	const tasks = createPlans({
		sql,
		clock: () => now,
		timezone: "Asia/Shanghai",
		theirs,
		decide: null,
		wake: async (at) => {
			woken.push(at);
		},
	});
	const tool = (name: string) => toolNamed(tasks.tools, name);
	return { tasks, tool, woken, tick: (ms: number) => (now += ms) };
}

describe("mine", () => {
	it("due", async () => {
		const { tasks, tool, woken, tick } = setup();
		const at = new Date(Date.UTC(2026, 11, 1, 1)).toISOString();
		await tool("schedule").execute({ note: "叫对方起床", at, repeat: "daily" });
		await tool("schedule").execute({ note: "问面试结果", at, repeat: "once" });
		expect(woken.at(-1)).toBe(Date.parse(at));
		await expect(
			tool("schedule").execute({ note: "x", at: "2026-11-01T00:00:00Z", repeat: "once" }),
		).rejects.toThrow("already passed");
		expect(await tasks.due()).toBeNull();
		tick(3_600_000);
		const prompt = await tasks.due();
		expect(prompt).toContain("叫对方起床");
		expect(prompt).toContain("问面试结果");
		expect(woken.at(-1)).toBe(Date.parse(at) + 86_400_000);
		expect(await tool("list_scheduled").execute({})).not.toContain("问面试结果");
	});
	it("summer time", async () => {
		const { tasks, tool, woken, tick } = setup("Europe/London", Date.UTC(2027, 2, 27, 7));
		await tool("schedule").execute({ note: "早安", at: "2027-03-27T08:00:00Z", repeat: "daily" });
		tick(3_600_000);
		await tasks.due();
		expect(woken.at(-1)).toBe(Date.UTC(2027, 2, 28, 7));
		tick(23 * 3_600_000);
		await tasks.due();
		expect(woken.at(-1)).toBe(Date.UTC(2027, 2, 29, 7));
	});
	it("cancel task", async () => {
		const { tool, woken } = setup();
		const at = new Date(Date.UTC(2026, 11, 2)).toISOString();
		await tool("schedule").execute({ note: "早安", at, repeat: "weekly" });
		expect(await tool("list_scheduled").execute({})).toContain("weekly：早安");
		expect(await tool("cancel_scheduled").execute({ id: 1 })).toBe("task 1 cancelled");
		expect(woken.at(-1)).toBeNull();
		expect(await tool("list_scheduled").execute({})).toBe("nothing scheduled");
	});
	it("task limit", async () => {
		const { tool } = setup();
		const at = new Date(Date.UTC(2026, 11, 2)).toISOString();
		for (let i = 0; i < 20; i++)
			await tool("schedule").execute({ note: `${i}`, at, repeat: "once" });
		await expect(tool("schedule").execute({ note: "x", at, repeat: "once" })).rejects.toThrow(
			"At most 20",
		);
	});
});
