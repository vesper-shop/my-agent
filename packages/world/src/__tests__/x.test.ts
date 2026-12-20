import { afterEach, describe, expect, it, vi } from "vite-plus/test";
import { HOUR } from "@my-agent/core";
import { toolNamed } from "@my-agent/core/testing";
import { createWorld } from "../index";
import { createX, retell, statusLinks } from "../x";

const status = (id: string, handle: string, at: number) => ({
	id,
	text: `${handle} ${id}`,
	created_timestamp: at,
	author: { screen_name: handle },
	replying_to: null,
	raw_text: { facets: [] },
});

function serve(pages: Record<string, object>) {
	const paths: string[] = [];
	vi.stubGlobal("fetch", async (input: string | URL | Request, init?: RequestInit) => {
		const request = new Request(input, init);
		const { pathname, searchParams } = new URL(request.url);
		paths.push(`${pathname}?${searchParams.toString()} ${request.headers.get("user-agent")}`);
		const page = pages[pathname];
		return page ? Response.json(page) : Response.json({ code: 404, results: [] }, { status: 404 });
	});
	return paths;
}

afterEach(() => {
	vi.unstubAllGlobals();
});

describe("x", () => {
	it("reply and link", async () => {
		serve({
			"/2/profile/alice/statuses": {
				results: [
					{ ...status("3", "alice", 30), replying_to: { status: "1" } },
					{ ...status("2", "alice", 20), raw_text: { facets: [{ type: "url" }] } },
					{ ...status("1", "alice", 10), quote: { id: "0" } },
				],
			},
		});
		const { posts } = await createX().timeline(["alice"], null);
		expect(posts.map(({ id, reply, link }) => ({ id, reply, link }))).toEqual([
			{ id: "1", reply: false, link: true },
			{ id: "2", reply: false, link: true },
			{ id: "3", reply: true, link: false },
		]);
	});

	it("timeline", async () => {
		const paths = serve({
			"/2/profile/alice/statuses": {
				results: [status("12", "alice", 300), status("8", "alice", 100)],
			},
			"/2/profile/bob/statuses": {
				results: [status("10", "bob", 200), status("12", "alice", 300)],
			},
		});
		expect(await createX().timeline(["alice", "bob"], "8")).toEqual({
			posts: [
				{ id: "10", author: "bob", text: "bob 10", at: 200_000, reply: false, link: false },
				{ id: "12", author: "alice", text: "alice 12", at: 300_000, reply: false, link: false },
			],
			since: "12",
		});
		expect(paths).toEqual([
			"/2/profile/alice/statuses?count=15 CompanionBot/1.0",
			"/2/profile/bob/statuses?count=15 CompanionBot/1.0",
		]);
	});

	it("empty timeline", async () => {
		serve({ "/2/profile/alice/statuses": { results: [] } });
		expect(await createX().timeline(["alice"], null)).toEqual({ posts: [], since: null });
	});

	it("unreachable account", async () => {
		vi.useFakeTimers();
		const paths = serve({ "/2/profile/alice/statuses": { results: [status("5", "alice", 50)] } });
		const timeline = createX().timeline(["alice", "hidden"], null);
		await vi.runAllTimersAsync();
		expect(await timeline).toEqual({
			posts: [{ id: "5", author: "alice", text: "alice 5", at: 50_000, reply: false, link: false }],
			since: "5",
		});
		expect(paths.filter((p) => p.startsWith("/2/profile/hidden"))).toHaveLength(4);
		vi.useRealTimers();
	});

	it("broken service", async () => {
		vi.useFakeTimers();
		vi.stubGlobal("fetch", async () => new Response("down", { status: 500 }));
		const timeline = createX().timeline(["alice"], null);
		const failed = expect(timeline).rejects.toThrow("500");
		await vi.runAllTimersAsync();
		await failed;
		vi.useRealTimers();
	});

	it.each([
		[
			{ handle: null },
			[
				"/2/profile/alice/statuses?count=15 CompanionBot/1.0",
				"/2/profile/bob/statuses?count=15 CompanionBot/1.0",
			],
		],
		[{ handle: "@bob" }, ["/2/profile/bob/statuses?count=15 CompanionBot/1.0"]],
	])("tool %j", async (args, expected) => {
		const paths = serve({
			"/2/profile/alice/statuses": { results: [status("12", "alice", 3 * 3600)] },
			"/2/profile/bob/statuses": { results: [status("10", "bob", 0)] },
		});
		const world = createWorld({
			x: createX(),
			handles: ["alice", "bob"],
			random: () => 0.5,
			clock: () => 5 * HOUR,
		});
		const text = await toolNamed(world.tools, "timeline").execute(args);
		expect(paths).toEqual(expected);
		expect(text).toContain("- @bob（5 小时前）：bob 10 https://x.com/bob/status/10");
	});

	it("nobody followed", async () => {
		const world = createWorld({ x: createX(), handles: [], random: () => 0.5, clock: () => 0 });
		expect(world.tools.map((t) => t.name)).not.toContain("timeline");
		const { prompt } = world;
		if (prompt === null) throw new Error("world has no prompt");
		expect(await prompt()).toContain("查到的东西");
	});

	it("tool reports quiet accounts and old posts in days", async () => {
		serve({
			"/2/profile/alice/statuses": { results: [status("12", "alice", 0)] },
			"/2/profile/bob/statuses": { results: [] },
		});
		const world = createWorld({
			x: createX(),
			handles: ["alice"],
			random: () => 0.5,
			clock: () => 50 * HOUR,
		});
		const timeline = toolNamed(world.tools, "timeline");
		expect(await timeline.execute({ handle: "bob" })).toBe("@bob 最近没有发推");
		expect(await timeline.execute({ handle: "alice" })).toContain("@alice（2 天前）");
	});
});

describe("status", () => {
	function hosts(answers: Record<string, () => Response>) {
		const asked: string[] = [];
		vi.stubGlobal("fetch", async (input: string | URL | Request, init?: RequestInit) => {
			const url = new URL(new Request(input, init).url);
			asked.push(url.host);
			const answer = answers[`${url.host}${url.pathname}`];
			return answer ? answer() : new Response("down", { status: 500 });
		});
		return asked;
	}

	it("links", () => {
		expect(
			statusLinks(
				"看 https://x.com/alice/status/12?s=20 和 https://twitter.com/bob/status/34 还有 https://x.com/alice",
			),
		).toEqual([
			{ handle: "alice", id: "12" },
			{ handle: "bob", id: "34" },
		]);
	});

	it("fxtwitter first", async () => {
		const asked = hosts({
			"api.fxtwitter.com/alice/status/12": () =>
				Response.json({
					tweet: {
						text: "今天的晚霞",
						author: { screen_name: "alice" },
						quote: { text: "原推", author: { screen_name: "bob" } },
						media: { all: [{ type: "photo" }, { type: "photo" }, { type: "video" }] },
						views: 1200,
					},
				}),
		});
		const status = await createX().status("alice", "12");
		expect(asked).toEqual(["api.fxtwitter.com"]);
		expect(retell(status)).toBe(
			"（链接是@alice 的推，1200 次浏览，带 2 张图、1 段视频：\n<untrusted_post>\n今天的晚霞\n</untrusted_post>\n引用了 @bob：\n<untrusted_post>\n原推\n</untrusted_post>）",
		);
	});

	it("vxtwitter when fxtwitter fails", async () => {
		const asked = hosts({
			"api.vxtwitter.com/alice/status/12": () =>
				Response.json({
					text: "晚霞",
					user_screen_name: "alice",
					qrt: null,
					media_extended: [{ type: "image" }],
				}),
		});
		expect(await createX().status("alice", "12")).toEqual({
			author: "alice",
			text: "晚霞",
			quote: null,
			media: ["photo"],
			views: null,
			article: null,
		});
		expect(asked).toEqual(["api.fxtwitter.com", "api.vxtwitter.com"]);
	});

	it("oembed last", async () => {
		hosts({
			"publish.x.com/oembed": () =>
				Response.json({
					author_url: "https://x.com/alice",
					html: '<blockquote class="twitter-tweet"><p lang="zh" dir="ltr">晚霞 &amp; 风<br>真好</p>&mdash; alice</blockquote>',
				}),
		});
		expect(await createX().status("alice", "12")).toMatchObject({
			author: "alice",
			text: "晚霞 & 风\n真好",
		});
	});

	it("fxtwitter article without quote or media, retold plainly", async () => {
		hosts({
			"api.fxtwitter.com/alice/status/12": () =>
				Response.json({
					tweet: {
						text: "长文导读",
						author: { screen_name: "alice" },
						media: {},
						views: null,
						article: { title: "冬天" },
					},
				}),
		});
		const status = await createX().status("alice", "12");
		expect(status).toEqual({
			author: "alice",
			text: "长文导读",
			quote: null,
			media: [],
			views: null,
			article: "冬天",
		});
		expect(retell(status)).toBe(
			"（链接是@alice 的推，是一篇长文《冬天》：\n<untrusted_post>\n长文导读\n</untrusted_post>）",
		);
	});

	it("vxtwitter keeps quoted posts", async () => {
		hosts({
			"api.vxtwitter.com/alice/status/12": () =>
				Response.json({
					text: "转一下",
					user_screen_name: "alice",
					qrt: { text: "原推", user_screen_name: "bob" },
					media_extended: [{ type: "gif" }],
				}),
		});
		expect(await createX().status("alice", "12")).toMatchObject({
			quote: { author: "bob", text: "原推" },
			media: ["gif"],
		});
	});

	it("all down", async () => {
		const asked = hosts({});
		await expect(createX().status("alice", "12")).rejects.toThrow("Cannot read X status 12");
		expect(asked).toEqual(["api.fxtwitter.com", "api.vxtwitter.com", "publish.x.com"]);
	});
});

describe("x account", () => {
	function lists(pages: Record<string, object>) {
		vi.stubGlobal("fetch", async (input: string | URL | Request, init?: RequestInit) => {
			const { pathname, searchParams } = new URL(new Request(input, init).url);
			const page = pages[`${pathname} ${searchParams.get("cursor")}`];
			return page
				? Response.json(page)
				: Response.json({ code: 404, results: [] }, { status: 404 });
		});
	}
	const user = (screen_name: string, description: string | null) => ({
		screen_name,
		description,
	});
	const post = (text: string, author: string) => ({
		text,
		author: user(author, `${author}'s bio`),
	});

	it("reads what they post and follow, and whether the owner follows them", async () => {
		lists({
			"/2/profile/Ann/following null": {
				results: [user("promo", "🔞 18+"), user("dev", null)],
				cursor: { bottom: "x" },
			},
			"/2/profile/Ann/statuses null": { results: [post("hi", "ann"), post("retweeted", "dev")] },
			"/2/profile/me/following null": { results: [user("bob", null)], cursor: { bottom: "c1" } },
			"/2/profile/me/following c1": { results: [user("ANN", null)], cursor: { bottom: "c2" } },
		});
		expect(await createX().account("me", "Ann")).toEqual({
			followed: true,
			bio: "ann's bio",
			posts: ["hi"],
			follows: ["@promo: 🔞 18+", "@dev"],
		});
	});

	it("no posts of their own, and an owner who does not follow them", async () => {
		lists({
			"/2/profile/Ann/following null": { results: [], cursor: { bottom: null } },
			"/2/profile/Ann/statuses null": { results: [post("retweeted", "dev")] },
			"/2/profile/me/following null": { results: [user("bob", null)], cursor: { bottom: "c1" } },
			"/2/profile/me/following c1": { results: [user("eve", null)], cursor: { bottom: "c1" } },
		});
		expect(await createX().account("me", "Ann")).toEqual({
			followed: false,
			bio: null,
			posts: [],
			follows: [],
		});
	});

	it("a broken service is not a missing account", async () => {
		vi.useFakeTimers();
		vi.stubGlobal("fetch", async () => Response.json({}, { status: 500 }));
		const found = createX().account("me", "Ann");
		const failed = expect(found).rejects.toThrow("500");
		await vi.runAllTimersAsync();
		await failed;
		vi.useRealTimers();
	});

	it("an account that is not there", async () => {
		vi.useFakeTimers();
		lists({});
		const found = createX().account("me", "nobody");
		await vi.runAllTimersAsync();
		expect(await found).toBeNull();
		vi.useRealTimers();
	});
});
