import type { Draft, XApi } from "@my-agent/x";
import type { Decide, State } from "@my-agent/decide";
import { HOUR } from "@my-agent/core";
import { nodeSql, toolNamed } from "@my-agent/core/testing";
import * as v from "valibot";
import { describe, expect, it } from "vite-plus/test";
import { createSocial, type Place } from "../index";
import { weight } from "../limits";

const CLEAN: Record<string, number> = {
	ai: 0.1,
	private: 0,
	identity: 0,
	place: 0,
	intimate: 0.1,
	voice: 0.9,
	pundit: 0.1,
	repeat: 0.1,
};

function judge(scores: Record<string, number>, states: State[]): Decide {
	const merged = { ...CLEAN, ...scores };
	return async (state, questions) => {
		states.push(state);
		return Object.fromEntries(
			Object.keys(questions).map((key) => {
				return [key, { type: "noul", noul: v.parse(v.number(), merged[key]) }];
			}),
		);
	};
}

function setup(decide: Decide | null, refuse: string | null) {
	let now = Date.parse("2026-12-08T02:00:00Z");
	let answering = false;
	let place: Place = "direct";
	const calls: (Draft | string)[] = [];
	const api: XApi = {
		post: async (draft) => {
			calls.push(draft);
			return refuse === null
				? { id: String(calls.length), refused: null }
				: { id: null, refused: refuse };
		},
	};
	const social = createSocial({
		sql: nodeSql(),
		decide,
		answering: () => answering,
		them: async () => ["对方叫小林，在大学读设计"],
		clock: () => now,
		timezone: "Asia/Shanghai",
		self: "柒夜",
		x: { api, handle: "milkybyte" },
		channel: {
			name: "@yiming1234",
			post: async (text, image) => {
				calls.push(`channel ${text}${image === null ? "" : ` [${await image.text()}]`}`);
				return refuse === null ? { id: "31", refused: null } : { id: null, refused: refuse };
			},
		},
		place: () => place,
		picture: (id) => (id === 1 ? new Blob(["jpeg"]) : null),
	});
	const run = (name: string, input: Record<string, string | number | null>) =>
		toolNamed(social.tools, name).execute(input);
	const tweet = (text: string) => run("tweet", { text });
	return {
		social,
		run,
		tweet,
		calls,
		tick: (ms: number) => (now += ms),
		ask: (on: boolean) => (answering = on),
		at: (p: Place) => (place = p),
	};
}

describe("social", () => {
	it("only posts, and only from a direct chat", async () => {
		const { social, run, tweet, calls, at } = setup(judge({}, []), null);
		expect(social.tools.map((t) => t.name)).toEqual(["tweet", "channel_post"]);
		at("group");
		expect(await tweet("今天的猫很乖")).toContain("not done");
		expect(await run("channel_post", { text: "今天的猫很乖" })).toContain("not done");
		at("direct");
		expect(await run("channel_post", { text: "今天的猫很乖" })).toBe("posted in the channel");
		expect(calls).toEqual(["channel 今天的猫很乖"]);
	});

	it("past midnight", async () => {
		const { tweet, tick } = setup(judge({}, []), null);
		await tweet("傍晚去河边走了一圈，风里有桂花味");
		tick(14.5 * HOUR);
		expect(await tweet("睡不着")).toContain("one a day");
	});

	it("one own post a day", async () => {
		const { tweet, tick, calls } = setup(judge({}, []), null);
		expect(await tweet("傍晚去河边走了一圈，风里有桂花味")).toBe(
			"posted https://x.com/milkybyte/status/1",
		);
		tick(13 * HOUR);
		expect(await tweet("又想喝抹茶了")).toContain("one a day");
		tick(12 * HOUR);
		expect(await tweet("又想喝抹茶了")).toBe("posted https://x.com/milkybyte/status/2");
		expect(calls).toEqual([
			{ text: "傍晚去河边走了一圈，风里有桂花味", image: null },
			{ text: "又想喝抹茶了", image: null },
		]);
	});

	it("posts a picture it drew", async () => {
		const { run, calls } = setup(judge({}, []), null);
		expect(await run("tweet", { text: "今天吃了牛肉面", picture: 2 })).toContain("no picture 2");
		expect(calls).toEqual([]);
		expect(await run("tweet", { text: "今天吃了牛肉面", picture: 1 })).toContain("posted");
		const [draft] = calls;
		expect(typeof draft === "object" && (await draft.image?.text())).toBe("jpeg");
	});

	it("what they ask for in chat does not count toward the day", async () => {
		const { tweet, run, ask, calls } = setup(judge({}, []), null);
		expect(await tweet("今天学会了煎蛋")).toContain("posted");
		expect(await run("channel_post", { text: "今天学会了煎蛋" })).toContain("posted");
		expect(await tweet("帮你发啦")).toContain("If they ask you to, you can");
		ask(true);
		expect(await tweet("帮你发啦")).toContain("posted");
		expect(await run("channel_post", { text: "你让我发的" })).toContain("posted");
		ask(false);
		expect(await tweet("又想发了")).toContain("one a day of your own");
		expect(calls).toHaveLength(4);
	});

	it("knows where it can still post today", async () => {
		const { social, tweet, run, tick, ask } = setup(judge({}, []), null);
		expect(social.open()).toEqual([
			"X（@milkybyte，用 tweet）",
			"频道 @yiming1234（用 channel_post）",
		]);
		ask(true);
		await tweet("帮你发啦");
		ask(false);
		expect(social.open()).toHaveLength(2);
		await tweet("今天学会了煎蛋");
		expect(social.open()).toEqual(["频道 @yiming1234（用 channel_post）"]);
		await run("channel_post", { text: "今天学会了煎蛋" });
		expect(social.open()).toEqual([]);
		tick(25 * HOUR);
		expect(social.open()).toHaveLength(2);
	});

	it("without X or a channel there is nothing to post to", () => {
		const social = createSocial({
			sql: nodeSql(),
			decide: null,
			answering: () => false,
			them: async () => [],
			clock: () => 0,
			timezone: "Asia/Shanghai",
			self: "柒夜",
			x: null,
			channel: null,
			place: () => "direct",
			picture: () => null,
		});
		expect(social.prompt).toBeNull();
		expect(social.tools).toEqual([]);
		expect(social.open()).toEqual([]);
		expect(social.mine("1")).toBe(false);
	});

	it("refuses links, punditry and length", async () => {
		const { tweet, calls } = setup(judge({}, []), null);
		expect(await tweet("看这个 https://example.com")).toContain("no links");
		expect(await tweet("新鲜感撑不住；差别在有没有人陪")).toContain("commentator");
		expect(await tweet("喵".repeat(141))).toContain("too long");
		expect(calls).toEqual([]);
	});

	it("weight", () => {
		expect(weight("hello")).toBe(5);
		expect(weight("你好")).toBe(4);
		expect(weight("喵".repeat(140))).toBe(280);
	});
});

describe("review", () => {
	it("holds what a hard check flags", async () => {
		const { tweet, calls } = setup(judge({ ai: 0.6, intimate: 0.8 }, []), null);
		expect(await tweet("今天的云好低")).toContain("AI wrote it; it reads like a private chat");
		expect(calls).toEqual([]);
	});

	it("holds a post that gives away who they are", async () => {
		const states: State[] = [];
		const { tweet, calls } = setup(judge({ identity: 0.7 }, states), null);
		expect(await tweet("今天陪小林赶设计作业")).toContain("who they really are");
		expect(states[0]?.them).toBe("对方叫小林，在大学读设计");
		expect(calls).toEqual([]);
	});

	it("holds a post that names a real place", async () => {
		const { tweet, calls } = setup(judge({ place: 0.8 }, []), null);
		expect(await tweet("今天在宁波老外滩吃了汤圆")).toContain("names a real place");
		expect(calls).toEqual([]);
	});

	it("tells her posts keep places vague and pictures drawn", async () => {
		const { social } = setup(judge({}, []), null);
		if (social.prompt === null) throw new Error("social has no prompt");
		expect(await social.prompt()).toContain("具体地名");
		for (const t of social.tools) {
			expect(t.description).toContain("发帖");
			expect(t.description).toContain("pixel or doodle");
		}
	});

	it("holds without a reviewer", async () => {
		const { tweet, calls } = setup(null, null);
		expect(await tweet("今天的云好低")).toContain("nobody can review");
		expect(calls).toEqual([]);
	});

	it("catches AI tells and prompt talk before asking", async () => {
		const states: State[] = [];
		const { tweet, calls } = setup(judge({}, states), null);
		expect(await tweet("总的来说，今天很开心")).toContain("AI wrote it");
		expect(await tweet("今天研究了一下 prompt")).toContain("prompts or instructions");
		expect(states).toEqual([]);
		expect(calls).toEqual([]);
	});

	it("holds what repeats her recent posts", async () => {
		const states: State[] = [];
		const { social, tweet, run, tick, ask } = setup(judge({ repeat: 0.8 }, states), null);
		expect(await tweet("下雨天一个人去吃面，老板多给了一勺猪油渣")).toContain("posted");
		expect(states[0]).toMatchObject({ before: "" });
		tick(25 * HOUR);
		expect(await tweet("今天下雨，去喝了碗热汤")).toContain("repeats what you posted lately");
		expect(states[1]).toMatchObject({ before: "- 下雨天一个人去吃面，老板多给了一勺猪油渣" });
		ask(true);
		expect(await run("channel_post", { text: "你让我发的那碗面" })).toBe("posted in the channel");
		ask(false);
		tick(25 * HOUR);
		expect(social.recent()).toEqual([
			"你让我发的那碗面",
			"下雨天一个人去吃面，老板多给了一勺猪油渣",
		]);
		await tweet("今天打游戏输了三把");
		expect(states[3]).toMatchObject({
			before: "- 你让我发的那碗面\n- 下雨天一个人去吃面，老板多给了一勺猪油渣",
		});
	});

	it("asks only about the draft", async () => {
		const states: State[] = [];
		const { tweet } = setup(judge({}, states), null);
		await tweet("好可爱");
		expect(states).toHaveLength(1);
		expect(states[0]).not.toHaveProperty("target");
	});
});

describe("voice", () => {
	it("kaomoji and emoji are hers", async () => {
		const { tweet, calls } = setup(judge({}, []), null);
		expect(await tweet("下雨了(；ω；) 想窝着打游戏www🎮")).toContain("posted");
		expect(calls).toHaveLength(1);
	});

	it("holds what does not sound like her", async () => {
		const { tweet } = setup(judge({ voice: 0.2 }, []), null);
		expect(await tweet("今日份的天空，分享给大家。")).toContain("does not sound like you");
	});
});

describe("refused", () => {
	it("takes a block calmly and does not count it", async () => {
		const { tweet, social, calls } = setup(judge({}, []), "You have been blocked");
		expect(await tweet("好可爱")).toContain("turned it down (You have been blocked)");
		expect(social.open()).toHaveLength(2);
		expect(calls).toHaveLength(1);
	});

	it("the channel too: held by review, or refused by Telegram", async () => {
		const held = setup(judge({ ai: 0.6 }, []), null);
		expect(await held.run("channel_post", { text: "今天的云好低" })).toContain("AI wrote it");
		expect(held.calls).toEqual([]);
		const refused = setup(judge({}, []), "Forbidden: bot is not a member");
		expect(await refused.run("channel_post", { text: "今天的云好低" })).toContain(
			"turned it down (Forbidden: bot is not a member)",
		);
		expect(refused.social.open()).toHaveLength(2);
	});
});

describe("channel", () => {
	it("one post a day, and knows it is hers", async () => {
		const { run, social, calls, tick } = setup(judge({}, []), null);
		expect(await run("channel_post", { text: "今天学会了做蛋饼" })).toBe("posted in the channel");
		expect(await run("channel_post", { text: "又做了一次" })).toContain("one a day");
		tick(25 * HOUR);
		expect(await run("channel_post", { text: "看 https://a.b" })).toContain("no links");
		expect(calls).toEqual(["channel 今天学会了做蛋饼"]);
		tick(25 * HOUR);
		expect(await run("channel_post", { text: "今天的蛋饼", picture: 2 })).toContain("no picture 2");
		expect(await run("channel_post", { text: "今天的蛋饼", picture: 1 })).toBe(
			"posted in the channel",
		);
		expect(calls.at(-1)).toBe("channel 今天的蛋饼 [jpeg]");
		expect(social.mine("31")).toBe(true);
		expect(social.mine("32")).toBe(false);
	});
});
