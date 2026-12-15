/// <reference types="node" />
import { afterEach, beforeEach, describe, expect, it, vi } from "vite-plus/test";
import { zone } from "@my-agent/core";
import { createRice, report, type Analytics, type RiceOptions } from "../index";

const NOW = Date.parse("2026-12-07T10:00:00.000Z");
const GATEWAY = "https://gateway.ai.cloudflare.com/v1/acct/default";

const meter = (percent: number, resetsAt: string) => ({ status: "ok", percent, resetsAt });
const balance = (total: string, available = true) => ({
	is_available: available,
	balance_infos: [{ currency: "CNY", total_balance: total }],
});

const credits = (total: number, windowLimits: object | null = null) => ({
	credits: {
		monthlyCredits: total,
		purchasedCredits: 0,
		freeCredits: 0,
		planId: "individual-provider",
	},
	windowLimits,
});
const limit = (used: number, cap: number, resetAt: string) => ({
	used,
	cap,
	resetAt: Date.parse(resetAt),
});

let requests: Request[] = [];
let answers: Record<string, () => Response> = {};
let neurons = 3456.4;
let queries: { query: string; params: Record<string, string> }[] = [];

const analytics: Analytics = {
	query: async (request) => {
		queries.push(request);
		return { data: [{ neurons }] };
	},
};
const options: RiceOptions = {
	gateway: { url: async (provider) => `${GATEWAY}/${provider}`, token: "aig" },
	analytics,
	clock: () => NOW,
};
const { stamp } = zone("Asia/Shanghai");

beforeEach(() => {
	requests = [];
	queries = [];
	neurons = 3456.4;
	answers = {
		"/v1/acct/default/deepseek/user/balance": () => Response.json(balance("12.50")),
		"/v1/acct/default/custom-opencode/usage": () =>
			Response.json({
				usage: {
					rolling: meter(30, "2026-12-07T15:00:00.000Z"),
					weekly: meter(2, "2026-12-09T00:00:00.000Z"),
					monthly: meter(50, "2027-01-01T00:00:00.000Z"),
				},
			}),
		"/v1/acct/default/custom-commandcode-api/billing/credits": () =>
			Response.json(
				credits(12.5, {
					limited: true,
					fiveHour: limit(4, 16, "2026-12-07T13:00:00.000Z"),
					weekly: limit(30, 40, "2026-12-10T00:00:00.000Z"),
				}),
			),
	};
	vi.stubGlobal("fetch", async (input: string | URL | Request, init?: RequestInit) => {
		const request = new Request(input, init);
		requests.push(request);
		const answer = answers[new URL(request.url).pathname];
		return answer ? answer() : new Response("not found", { status: 404 });
	});
});
afterEach(() => vi.unstubAllGlobals());

const check = (rice: RiceOptions) =>
	Promise.all(createRice(rice).map(async (m) => ({ food: m.food, ...(await m.check(stamp)) })));

describe("rice", () => {
	it("all meters", async () => {
		expect(await check(options)).toEqual([
			{ food: "DeepSeek", hungry: false, left: "还剩 12.50 CNY" },
			{ food: "OpenCode", hungry: false, left: "这个月吃掉 50%，2027-01-01 08:00 才补上" },
			{
				food: "Command Code",
				hungry: false,
				left: "还剩 $12.50，这周吃掉 75%，2026-12-10 08:00 才补上",
			},
			{
				food: "Workers AI",
				hungry: false,
				left: "今天的免费份吃掉 35%，2026-12-08 08:00 补上，再吃就要花钱",
			},
		]);
		for (const request of requests) {
			expect(request.headers.get("cf-aig-authorization")).toBe("Bearer aig");
			expect(request.headers.has("authorization")).toBe(false);
		}
		expect(queries).toEqual([
			{
				query: expect.stringContaining("events.aiInference"),
				params: { start: "2026-12-07T00:00:00.000Z" },
			},
		]);
	});

	it("hungry", async () => {
		answers["/v1/acct/default/deepseek/user/balance"] = () =>
			Response.json(balance("-0.12", false));
		answers["/v1/acct/default/custom-opencode/usage"] = () =>
			Response.json({
				usage: {
					rolling: meter(0, "2026-12-08T01:00:00.000Z"),
					weekly: { status: "rate-limited", percent: 100, resetsAt: "2026-12-14T00:00:00.000Z" },
					monthly: meter(99, "2026-12-15T01:00:00.000Z"),
				},
			});
		answers["/v1/acct/default/custom-commandcode-api/billing/credits"] = () =>
			Response.json(
				credits(9, {
					limited: true,
					fiveHour: limit(16, 16, "2026-12-07T13:00:00.000Z"),
					weekly: null,
				}),
			);
		neurons = 9414.3;
		const meals = await check(options);
		expect(meals).toEqual([
			{ food: "DeepSeek", hungry: true, left: "还剩 -0.12 CNY" },
			{ food: "OpenCode", hungry: true, left: "这周吃光了，2026-12-14 08:00 才补上" },
			{
				food: "Command Code",
				hungry: true,
				left: "还剩 $9.00，这五小时吃光了，2026-12-07 21:00 才补上",
			},
			{
				food: "Workers AI",
				hungry: true,
				left: "今天的免费份吃掉 94%，2026-12-08 08:00 补上，再吃就要花钱",
			},
		]);
	});

	it("command code without windows", async () => {
		answers["/v1/acct/default/custom-commandcode-api/billing/credits"] = () =>
			Response.json(credits(3.2));
		const commandcode = createRice(options).find((m) => m.id === "commandcode");
		expect(await commandcode?.check(stamp)).toEqual({ hungry: true, left: "还剩 $3.20" });
	});

	it("plan gone", async () => {
		answers["/v1/acct/default/custom-opencode/usage"] = () =>
			Response.json({ error: "subscription expired" }, { status: 403 });
		answers["/v1/acct/default/custom-commandcode-api/billing/credits"] = () =>
			Response.json({ credits: null, windowLimits: null });
		const [, opencode, commandcode] = createRice(options);
		expect(await opencode?.check(stamp)).toEqual({
			hungry: true,
			left: "吃不上了，套餐可能过期了",
		});
		expect(await commandcode?.check(stamp)).toEqual({ hungry: true, left: "还剩 $0.00" });
	});

	it("deepseek out of credit", async () => {
		answers["/v1/acct/default/deepseek/user/balance"] = () => new Response("", { status: 402 });
		const [deepseek] = createRice(options);
		expect(await deepseek?.check(stamp)).toEqual({
			hungry: true,
			left: "吃不上了，套餐可能过期了",
		});
	});

	it("neurons only", async () => {
		const meters = createRice({ ...options, gateway: null });
		expect(meters.map((m) => m.food)).toEqual(["Workers AI"]);
	});

	it("unreadable meter", async () => {
		answers = {};
		const [deepseek, , , neurons] = createRice({
			...options,
			analytics: { query: () => Promise.reject(new Error("dataset not found")) },
		});
		await expect(deepseek?.check(stamp)).rejects.toThrow("404");
		await expect(neurons?.check(stamp)).rejects.toThrow("dataset not found");
	});

	it("report", async () => {
		delete answers["/v1/acct/default/deepseek/user/balance"];
		expect(await report(createRice(options), stamp)).toEqual([
			"DeepSeek：查询失败（deepseek/user/balance answered 404）",
			"OpenCode：这个月吃掉 50%，2027-01-01 08:00 才补上",
			"Command Code：还剩 $12.50，这周吃掉 75%，2026-12-10 08:00 才补上",
			"Workers AI：今天的免费份吃掉 35%，2026-12-08 08:00 补上，再吃就要花钱",
		]);
		const [, london] = await report(createRice(options), zone("Europe/London").stamp);
		expect(london).toBe("OpenCode：这个月吃掉 50%，2027-01-01 00:00 才补上");
	});
});
