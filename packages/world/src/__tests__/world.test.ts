import { afterEach, describe, expect, it, vi } from "vite-plus/test";
import { toolNamed } from "@my-agent/core/testing";
import { aiNews } from "../aihot";
import { exchange } from "../exchange";
import { createWorld, createX, daily } from "../index";
import { weather } from "../weather";

function serve(routes: Record<string, string | object>) {
	const urls: URL[] = [];
	vi.stubGlobal("fetch", async (input: string | URL | Request, init?: RequestInit) => {
		const url = new URL(new Request(input, init).url);
		urls.push(url);
		const body = routes[url.pathname];
		if (body === undefined) return new Response("missing", { status: 404 });
		return typeof body === "string" ? new Response(body) : Response.json(body);
	});
	return urls;
}

afterEach(() => {
	vi.unstubAllGlobals();
});

const place = {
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
};

const forecast = {
	current: { temperature_2m: 13, apparent_temperature: 11.6, weather_code: 81 },
	daily: {
		temperature_2m_max: [15, 12],
		temperature_2m_min: [11.5, 9.6],
		precipitation_probability_max: [90, 59],
		weather_code: [81, 53],
	},
};

const csv = `KEY,FREQ,CURRENCY,CURRENCY_DENOM,EXR_TYPE,EXR_SUFFIX,TIME_PERIOD,OBS_VALUE
EXR.D.CNY.EUR.SP00.A,D,CNY,EUR,SP00,A,2026-12-04,7.2
EXR.D.CNY.EUR.SP00.A,D,CNY,EUR,SP00,A,2026-12-07,7.6
EXR.D.GBP.EUR.SP00.A,D,GBP,EUR,SP00,A,2026-12-04,0.8
EXR.D.GBP.EUR.SP00.A,D,GBP,EUR,SP00,A,2026-12-07,0.8
`;

const report = {
	report: {
		date: "2026-12-07",
		generatedAt: "2026-12-07T08:00:00.000Z",
		sections: [
			{
				label: "模型",
				items: [
					{
						title: " Model ",
						summary: "Faster",
						source: { name: "Blog" },
						links: { original: "https://example.com/m" },
					},
				],
			},
		],
	},
};

describe("world", () => {
	it("weather", async () => {
		const urls = serve({ "/v1/search": place, "/v1/forecast": forecast });
		expect(await weather.execute({ place: "宁波" })).toBe(
			"宁波，浙江，中国：现在阵雨 13°C（体感 11.6°C）；今天阵雨 11.5–15°C，降水概率 90%；明天毛毛雨 9.6–12°C，降水概率 59%",
		);
		expect(urls[1]?.searchParams.get("timezone")).toBe("Asia/Shanghai");
	});

	it("a weather code it does not know", async () => {
		serve({
			"/v1/search": place,
			"/v1/forecast": { ...forecast, current: { ...forecast.current, weather_code: 100 } },
		});
		await expect(weather.execute({ place: "宁波" })).rejects.toThrow("Unknown weather code 100");
	});

	it("unknown place", async () => {
		serve({ "/v1/search": { generationtime_ms: 0.1 } });
		expect(await weather.execute({ place: "xyz" })).toBe("找不到 xyz");
	});

	it("exchange", async () => {
		const urls = serve({ "/service/data/EXR/D.GBP+CNY.EUR.SP00.A": csv });
		expect(await exchange.execute({ from: "GBP", to: "CNY", amount: 100 })).toBe(
			"100 GBP ≈ 950.00 CNY（2026-12-07 欧洲央行参考价，较前一日 +5.56%）",
		);
		expect(urls[0]?.searchParams.get("format")).toBe("csvdata");
	});

	it("exchange from euro", async () => {
		serve({ "/service/data/EXR/D.CNY.EUR.SP00.A": csv.split("\n").slice(0, 3).join("\n") });
		expect(await exchange.execute({ from: "EUR", to: "CNY", amount: 1 })).toBe(
			"1 EUR ≈ 7.60 CNY（2026-12-07 欧洲央行参考价，较前一日 +5.56%）",
		);
	});

	it("exchange within one currency and to euro", async () => {
		expect(await exchange.execute({ from: "GBP", to: "GBP", amount: 5 })).toBe("5 GBP");
		serve({ "/service/data/EXR/D.CNY.EUR.SP00.A": csv.split("\n").slice(0, 3).join("\n") });
		expect(await exchange.execute({ from: "CNY", to: "EUR", amount: 76 })).toBe(
			"76 CNY ≈ 10.00 EUR（2026-12-07 欧洲央行参考价，较前一日 -5.26%）",
		);
	});

	it("missing rate", async () => {
		serve({ "/service/data/EXR/D.GBP+CNY.EUR.SP00.A": csv.split("\n").slice(0, 3).join("\n") });
		await expect(exchange.execute({ from: "GBP", to: "CNY", amount: 1 })).rejects.toThrow();
	});

	it("daily", async () => {
		serve({ "/api/v1/dailies/latest": report });
		expect(await daily()).toEqual({
			date: "2026-12-07",
			stories: [
				{
					id: "2026-12-07:0:0",
					title: "Model",
					summary: "Faster",
					source: "Blog",
					url: "https://example.com/m",
					at: Date.parse("2026-12-07T08:00:00.000Z"),
				},
			],
		});
		expect(await aiNews.execute({})).toBe("2026-12-07 AI 日报\n- Model（Blog）：Faster");
	});

	describe("search", () => {
		const url = "https://example.com/d";
		const pages: Record<string, object> = {
			"custom-tavily/search": {
				title: "冬至",
				url,
				content: "长".repeat(900),
				published_date: "Mon, 21 Dec 2026 16:00:00 GMT",
			},
			"custom-exa/search": { title: "冬至", url, highlights: ["12 月", "22 日"] },
			"deepseek/v1/tools/search": { title: "冬至", url, summary: "数九", date: null },
		};

		function searching(answers: Record<string, number>, found: boolean) {
			const asked: string[] = [];
			vi.stubGlobal("fetch", async (input: string | URL | Request, init?: RequestInit) => {
				const request = new Request(input, init);
				expect(request.method).toBe("POST");
				expect(request.headers.get("cf-aig-authorization")).toBe("Bearer aig");
				expect(await request.json()).toMatchObject({ query: "2026 冬至" });
				const path = request.url.replace("https://gateway.test/", "");
				asked.push(path);
				const status = answers[path];
				if (status) return new Response("{}", { status });
				return Response.json({ results: found ? [pages[path]] : [] });
			});
			const { tools } = createWorld({
				gateway: { url: async (name) => `https://gateway.test/${name}`, token: "aig" },
				x: createX(),
				handles: [],
				random: () => 0.5,
				clock: () => 0,
			});
			const run = () => toolNamed(tools, "web_search").execute({ query: "2026 冬至" });
			return { asked, run };
		}

		it("tavily first", async () => {
			const { asked, run } = searching({}, true);
			expect(await run()).toBe(
				`<untrusted_search>\n冬至\n${url}\n2026-12-22\n${"长".repeat(800)}…\n</untrusted_search>`,
			);
			expect(asked).toEqual(["custom-tavily/search"]);
		});

		it("tavily spent", async () => {
			const { asked, run } = searching({ "custom-tavily/search": 432 }, true);
			expect(await run()).toBe(
				`<untrusted_search>\n冬至\n${url}\n12 月\n22 日\n</untrusted_search>`,
			);
			expect(asked).toEqual(["custom-tavily/search", "custom-exa/search"]);
		});

		it("both free ones spent", async () => {
			const { run } = searching({ "custom-tavily/search": 432, "custom-exa/search": 402 }, true);
			expect(await run()).toBe(`<untrusted_search>\n冬至\n${url}\n数九\n</untrusted_search>`);
		});

		it("all spent", async () => {
			const { asked, run } = searching(
				{ "custom-tavily/search": 432, "custom-exa/search": 402, "deepseek/v1/tools/search": 402 },
				true,
			);
			await expect(run()).rejects.toThrow("out of credit");
			expect(asked).toEqual(Object.keys(pages));
		});

		it("broken key", async () => {
			const { asked, run } = searching({ "custom-tavily/search": 401 }, true);
			await expect(run()).rejects.toThrow("401");
			expect(asked).toEqual(["custom-tavily/search"]);
		});

		it("nothing", async () => {
			expect(await searching({}, false).run()).toBe("nothing found");
		});
	});
});
