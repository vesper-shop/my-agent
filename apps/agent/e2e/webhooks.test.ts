import { afterAll, beforeAll, describe, expect, it } from "vite-plus/test";
import * as v from "valibot";
import { UNSENT } from "#companion/pi";
import {
	Completion,
	DISCORD_BOT,
	feishuRequest,
	RECALLED,
	SEEN,
	startDevServer,
	startMockApis,
	THOUGHT,
	waitFor,
	type DevServer,
	type MockApis,
	type SignedRequest,
} from "./harness";

const TELEGRAM_SECRET = "e2e-secret";
const FEISHU_TOKEN = "e2e-verification";
const FEISHU_KEY = "e2e-encrypt-key";
const run = 100;
const CHANNEL = -1001;
const GROUP = -1002;
const DOOR = -1003978730875;

let mock: MockApis;
let dev: DevServer;

beforeAll(async () => {
	mock = await startMockApis();
	dev = await startDevServer({
		OWNERS: JSON.stringify({
			"telegram:42": "e2e",
			"telegram:43": "me",
			[`telegram:${CHANNEL}`]: "e2e",
			[`telegram:${GROUP}`]: "e2e",
			"feishu:ou_e2e": "e2e",
			"discord:4242": "e2e",
			"my-auth:owner_e2e": "e2e",
		}),
		TELEGRAM_BOT_TOKEN: "e2e-token",
		TELEGRAM_WEBHOOK_SECRET: TELEGRAM_SECRET,
		TELEGRAM_API_ROOT: mock.url,
		FEISHU_APP_ID: "cli_e2e",
		FEISHU_APP_SECRET: "e2e",
		FEISHU_VERIFICATION_TOKEN: FEISHU_TOKEN,
		FEISHU_ENCRYPT_KEY: FEISHU_KEY,
		FEISHU_API_BASE: mock.url,
		DISCORD_BOT_TOKEN: "e2e-discord",
		DISCORD_API_BASE: mock.url,
		MODEL_API_BASE: `${mock.url}/v1`,
		NMEM_API_URL: mock.url,
		NMEM_API_KEY: "e2e",
		NMEM_SPACE: "companion",
		CF_AIG_TOKEN: "e2e",
		REPLY_PACING: "false",
		VESPER_TOKEN: "mat_e2e",
		VESPER_API_BASE: mock.url,
	});
});

afterAll(async () => {
	await dev?.stop();
	await mock?.close();
});

const sent = (suffix: string) => mock.calls.filter((c) => c.path.endsWith(suffix));
const bodies = (suffix: string) => sent(suffix).map((c) => JSON.parse(c.body));
const lastPrompt = () => v.parse(Completion, sent("/chat/completions").at(-1)?.body).messages;

function telegram(update: object) {
	return fetch(`${dev.url}/webhooks/telegram`, {
		method: "POST",
		headers: {
			"content-type": "application/json",
			"x-telegram-bot-api-secret-token": TELEGRAM_SECRET,
		},
		body: JSON.stringify(update),
	});
}

const now = () => Math.floor(Date.now() / 1000);
const user = (id: number) => ({ id, is_bot: false, first_name: "u" });

function telegramUpdate(updateId: number, fromId: number, text: string) {
	return telegram({
		update_id: updateId,
		message: {
			message_id: updateId,
			date: now(),
			text,
			from: user(fromId),
			chat: { id: fromId, type: "private", first_name: "u" },
		},
	});
}

describe("telegram webhook", () => {
	it("owner command", async () => {
		const prompts = sent("/chat/completions").length;
		const before = sent("/sendMessage").length;
		const response = await telegram({
			update_id: run - 1,
			message: {
				message_id: run - 1,
				date: now(),
				text: "/status",
				entities: [{ type: "bot_command", offset: 0, length: 7 }],
				from: user(42),
				chat: { id: 42, type: "private", first_name: "u" },
			},
		});
		expect(response.status).toBe(200);
		await waitFor(() => sent("/sendMessage").length > before);
		const [reply] = bodies("/sendMessage").slice(before);
		expect(reply).toMatchObject({ chat_id: "42" });
		expect(reply.text).toContain("状态：");
		expect(bodies("/setMyCommands")).toContainEqual(
			expect.objectContaining({ scope: { type: "chat", chat_id: 42 } }),
		);
		expect(sent("/chat/completions")).toHaveLength(prompts);
	});

	it("join request", async () => {
		await telegramUpdate(run + 899, 43, "在吗");
		await waitFor(() => bodies("/setMessageReaction").some((b) => b.chat_id === "43"));
		await new Promise((r) => setTimeout(r, 2_000));
		const before = sent("/sendMessage").length;
		const asked = await telegram({
			update_id: run + 900,
			chat_join_request: {
				chat: { id: DOOR, type: "channel", title: "c" },
				from: user(77),
				user_chat_id: 77,
				date: now(),
			},
		});
		expect(asked.status).toBe(200);
		await waitFor(() => sent("/sendMessage").length > before);
		for (const [i, text] of ["你好", "我没有推特", "就是我"].entries())
			await telegramUpdate(run + 901 + i, 77, text);
		await waitFor(() => bodies("/sendMessage").slice(before).length === 4);
		const said = bodies("/sendMessage").slice(before);
		expect(said.every((b) => b.chat_id === "77")).toBe(true);
		expect(said.map((b) => b.text).at(-1)).toContain("人工审核");
		await waitFor(() =>
			sent("/chat/completions").some(
				(c) => c.body.includes("（77）") && c.body.includes("三句之内没给出能核对上的 X 用户名"),
			),
		);
		await new Promise((r) => setTimeout(r, 2_000));
		expect(sent("/chat/completions").some((c) => c.body.includes("对方：我没有推特\\n"))).toBe(
			true,
		);
		expect(sent("/approveChatJoinRequest")).toHaveLength(0);

		const declined = sent("/sendMessage").length;
		await telegram({
			update_id: run + 905,
			message: {
				message_id: run + 905,
				date: now(),
				text: "/decline 77",
				entities: [{ type: "bot_command", offset: 0, length: 8 }],
				from: user(43),
				chat: { id: 43, type: "private", first_name: "u" },
			},
		});
		await waitFor(() =>
			bodies("/sendMessage")
				.slice(declined)
				.some((b) => b.chat_id === "43"),
		);
		expect(bodies("/sendMessage").slice(declined).at(-1).text).toContain("已拒绝 u（77）");
		expect(bodies("/declineChatJoinRequest")).toEqual([{ chat_id: String(DOOR), user_id: 77 }]);
		await telegram({
			update_id: run + 906,
			chat_join_request: {
				chat: { id: DOOR, type: "channel", title: "c" },
				from: user(77),
				user_chat_id: 77,
				date: now(),
			},
		});
		await waitFor(() =>
			bodies("/sendMessage")
				.slice(declined)
				.some((b) => b.chat_id === "77"),
		);

		const members = async (id: number, inside: boolean) => {
			const status = (yes: boolean) => ({ user: user(77), status: yes ? "member" : "left" });
			await telegram({
				update_id: run + id,
				chat_member: {
					chat: { id: DOOR, type: "channel", title: "c" },
					from: user(43),
					date: now(),
					old_chat_member: status(!inside),
					new_chat_member: status(inside),
				},
			});
			await new Promise((r) => setTimeout(r, 2_000));
			const before = sent("/sendMessage").length;
			await telegram({
				update_id: run + id + 1,
				message: {
					message_id: run + id + 1,
					date: now(),
					text: "/members 77",
					entities: [{ type: "bot_command", offset: 0, length: 8 }],
					from: user(43),
					chat: { id: 43, type: "private", first_name: "u" },
				},
			});
			await waitFor(() => sent("/sendMessage").length > before);
			return bodies("/sendMessage").at(-1).text;
		};
		expect(await members(907, true)).toBe("已通过｜u（77）");
		expect(await members(909, false)).toBe("还没有人申请加入。");
	});

	it("approve", async () => {
		const before = sent("/sendMessage").length;
		const said = (chat: string) =>
			bodies("/sendMessage")
				.slice(before)
				.filter((b) => b.chat_id === chat)
				.map((b) => b.text);
		await telegram({
			update_id: run + 920,
			chat_join_request: {
				chat: { id: DOOR, type: "channel", title: "c" },
				from: user(78),
				user_chat_id: 78,
				date: now(),
			},
		});
		await waitFor(() => said("78").length === 1);
		await telegram({
			update_id: run + 921,
			message: {
				message_id: run + 921,
				date: now(),
				text: "/approve 78",
				entities: [{ type: "bot_command", offset: 0, length: 8 }],
				from: user(43),
				chat: { id: 43, type: "private", first_name: "u" },
			},
		});
		await waitFor(() => said("43").length === 1 && said("78").length === 2);
		expect(bodies("/approveChatJoinRequest")).toEqual([{ chat_id: String(DOOR), user_id: 78 }]);
		expect(said("43")[0]).toContain("u（78）");
	});

	it("wrong secret", async () => {
		const response = await fetch(`${dev.url}/webhooks/telegram`, {
			method: "POST",
			headers: { "x-telegram-bot-api-secret-token": "wrong" },
			body: "{}",
		});
		expect(response.status).toBe(401);
	});

	it("burst", async () => {
		const before = sent("/sendMessage").length;
		expect((await telegramUpdate(run, 42, "在吗")).status).toBe(200);
		expect((await telegramUpdate(run, 42, "在吗")).status).toBe(200); // retry
		expect((await telegramUpdate(run + 1, 42, "想你了")).status).toBe(200);
		expect((await telegramUpdate(run + 2, 7, "hi")).status).toBe(200); // stranger

		const prompted = (text: string) => sent("/chat/completions").some((c) => c.body.includes(text));
		await waitFor(() => prompted("想你了") && sent("/sendMessage").length > before);
		await new Promise((r) => setTimeout(r, 2_000));
		const replies = bodies("/sendMessage").slice(before);
		expect(replies.every((b) => b.chat_id === "42")).toBe(true);
		const said = lastPrompt()
			.filter((m) => m.role === "user")
			.map((m) => m.content);
		expect(said.filter((t) => t.includes("在吗"))).toHaveLength(1);
		expect(said.filter((t) => t.includes("hi"))).toHaveLength(0);
		expect(bodies("/setMessageReaction").at(-1)).toEqual({
			chat_id: "42",
			message_id: run + 1,
			reaction: [{ type: "emoji", emoji: "🤗" }],
		});
	});

	it("memory outage", async () => {
		const before = sent("/sendMessage").length;
		const searches = mock.tools.length;
		mock.memory.down = true;
		expect((await telegramUpdate(run + 5, 42, "记得我吗")).status).toBe(200);
		await waitFor(() => mock.tools.length >= searches + 3, 20_000);
		mock.memory.down = false;
		await waitFor(() => sent("/sendMessage").length > before, 30_000);
		expect(bodies("/sendMessage").at(-1).text).toContain("记得我吗");
	});

	it("status names the model that answered", async () => {
		const before = sent("/sendMessage").length;
		await telegram({
			update_id: run + 3,
			message: {
				message_id: run + 3,
				date: now(),
				text: "/status",
				entities: [{ type: "bot_command", offset: 0, length: 7 }],
				from: user(42),
				chat: { id: 42, type: "private", first_name: "u" },
			},
		});
		await waitFor(() => sent("/sendMessage").length > before);
		expect(bodies("/sendMessage").slice(before).at(-1).text).toContain(
			"聊天：mock 的 local-served（",
		);
	});

	it("prompt", async () => {
		expect(mock.tools).toContain("memory_search");
		const [system, ...rest] = lastPrompt();
		expect(system).toMatchObject({ role: "system", content: expect.stringContaining("柒夜") });
		expect(system).toMatchObject({ content: expect.not.stringContaining("## 想起来的事") });
		expect(rest).toContainEqual({
			role: "user",
			content: expect.stringMatching(
				new RegExp(`^<state>\\n[\\s\\S]*## 想起来的事[\\s\\S]*${RECALLED}[\\s\\S]*</state>`),
			),
		});
		const request = bodies("/chat/completions").at(-1);
		expect(request).toMatchObject({
			temperature: expect.any(Number),
			max_tokens: expect.toSatisfy((n: number) => n >= THOUGHT),
		});
		expect(request).toHaveProperty("thinking");
		const offered = JSON.stringify(request);
		for (const name of ["review_memories", "revise_memory", "retire_memory", "write_week"])
			expect(offered).toContain(name);
	});

	it("answers a poke", async () => {
		const before = sent("/sendMessage").length;
		const reacted = await telegram({
			update_id: run + 10,
			message_reaction: {
				chat: { id: 42, type: "private", first_name: "u" },
				message_id: 1,
				user: user(42),
				date: now(),
				old_reaction: [],
				new_reaction: [{ type: "emoji", emoji: "❤" }],
			},
		});
		expect(reacted.status).toBe(200);
		await waitFor(() =>
			bodies("/sendMessage")
				.slice(before)
				.some((b) => b.chat_id === "42" && b.text.includes("点了 ❤")),
		);
	});

	it("draws", async () => {
		const before = sent("/sendPhoto").length;
		expect((await telegramUpdate(run + 50, 42, "画只猫给我")).status).toBe(200);
		await waitFor(() => sent("/sendPhoto").length > before);
		const photo = sent("/sendPhoto").at(-1);
		expect(photo?.body).toContain("e2e-jpeg");
		expect(photo?.body).toContain("filename=drawing.jpg");
		const generated = sent("/images/generations").at(-1);
		expect(generated?.body).toContain("a cat. An adorable doodle");
	});

	it("reads their journal", async () => {
		const before = bodies("/sendMessage").length;
		expect((await telegramUpdate(run + 60, 42, "猜猜我最近在忙什么")).status).toBe(200);
		await waitFor(() =>
			bodies("/sendMessage")
				.slice(before)
				.some((b) => b.chat_id === "42" && b.text === "看到你写了：交了中期报告，松一口气"),
		);
		expect(sent("/api/entries/documents")).toHaveLength(1);
	});

	it("sticker", async () => {
		const sticker = (updateId: number) =>
			telegram({
				update_id: updateId,
				message: {
					message_id: updateId,
					date: now(),
					from: user(42),
					chat: { id: 42, type: "private", first_name: "u" },
					reply_to_message: {
						message_id: run + 1,
						date: now(),
						chat: { id: 42, type: "private", first_name: "u" },
						text: "想你了",
					},
					sticker: {
						file_id: "s",
						file_unique_id: "s",
						type: "regular",
						width: 512,
						height: 512,
						is_animated: true,
						is_video: false,
						emoji: "😂",
						thumbnail: { file_id: "t", file_unique_id: "t", width: 128, height: 128 },
					},
				},
			});
		const told = () =>
			sent("/chat/completions").filter((c) => c.body.includes(`发来一个表情包：😂，画的是${SEEN}`))
				.length;
		expect((await sticker(run + 30)).status).toBe(200);
		await waitFor(() => told() > 0);
		expect(sent("/chat/completions").some((c) => c.body.includes("自己说的「想你了」"))).toBe(true);
		expect(bodies("/getFile")).toEqual([{ file_id: "t" }]);
		expect(
			sent("/chat/completions").some((c) => c.body.includes('"url":"data:image/jpeg;base64,')),
		).toBe(true);
		const before = told();
		expect((await sticker(run + 31)).status).toBe(200);
		await waitFor(() => told() > before);
		expect(sent("/getFile")).toHaveLength(1);
	});

	it("channel post", async () => {
		const before = sent("/sendMessage").length;
		const forwarded = await telegram({
			update_id: run + 20,
			message: {
				message_id: 900,
				date: now(),
				text: "今天的晚霞",
				is_automatic_forward: true,
				sender_chat: { id: CHANNEL, type: "channel", title: "c" },
				from: { id: 777000, is_bot: false, first_name: "Telegram" },
				chat: { id: GROUP, type: "supergroup", title: "g" },
			},
		});
		expect(forwarded.status).toBe(200);
		const replies = () =>
			bodies("/sendMessage")
				.slice(before)
				.filter((b) => b.chat_id === String(GROUP));
		await waitFor(() => replies().some((b) => b.text === "收到：今天的晚霞"));
		for (const reply of replies())
			expect(reply).toMatchObject({
				chat_id: String(GROUP),
				reply_parameters: { message_id: 900 },
			});
	});

	it("comment under a post", async () => {
		const before = sent("/sendMessage").length;
		const commented = await telegram({
			update_id: run + 21,
			message: {
				message_id: 901,
				message_thread_id: 900,
				date: now(),
				text: "好看吗",
				from: user(42),
				chat: { id: GROUP, type: "supergroup", title: "g" },
				reply_to_message: {
					message_id: 900,
					date: now(),
					text: "今天的晚霞",
					is_automatic_forward: true,
					sender_chat: { id: CHANNEL, type: "channel", title: "c" },
					chat: { id: GROUP, type: "supergroup", title: "g" },
				},
			},
		});
		expect(commented.status).toBe(200);
		const replies = () =>
			bodies("/sendMessage")
				.slice(before)
				.filter((b) => b.chat_id === String(GROUP));
		await waitFor(() => replies().length > 0);
		expect(JSON.stringify(lastPrompt())).toContain("评论区里的留言");
		expect(replies()).toEqual([
			expect.objectContaining({ reply_parameters: expect.objectContaining({ message_id: 900 }) }),
		]);
	});

	it("reacts without a word", async () => {
		const before = sent("/sendMessage").length;
		const commented = await telegram({
			update_id: run + 80,
			message: {
				message_id: run + 80,
				message_thread_id: 900,
				date: now(),
				text: "喵喵",
				from: user(42),
				chat: { id: GROUP, type: "supergroup", title: "g" },
			},
		});
		expect(commented.status).toBe(200);
		await waitFor(() => bodies("/setMessageReaction").some((b) => b.message_id === run + 80));
		await waitFor(() => sent("/chat/completions").some((c) => c.body.includes(UNSENT)));
		await new Promise((r) => setTimeout(r, 1_000));
		expect(bodies("/sendMessage").slice(before)).toEqual([]);
	});

	it("a comment left in text still goes under the post", async () => {
		const posted = await telegram({
			update_id: run + 85,
			message: {
				message_id: 985,
				date: now(),
				text: "小辫子（？",
				is_automatic_forward: true,
				sender_chat: { id: CHANNEL, type: "channel", title: "c" },
				from: { id: 777000, is_bot: false, first_name: "Telegram" },
				chat: { id: GROUP, type: "supergroup", title: "g" },
			},
		});
		expect(posted.status).toBe(200);
		await waitFor(() => bodies("/sendMessage").some((b) => b.text === "辫子好看"));
		expect(bodies("/sendMessage").filter((b) => b.text === "辫子好看")).toEqual([
			expect.objectContaining({
				chat_id: String(GROUP),
				reply_parameters: expect.objectContaining({ message_id: 985 }),
			}),
		]);
		expect(sent("/chat/completions").some((c) => c.body.includes(UNSENT))).toBe(true);
	});

	it("tells them apart in the comments", async () => {
		const before = sent("/sendMessage").length;
		const comment = (updateId: number, from: object, text: string) =>
			telegram({
				update_id: updateId,
				message: {
					message_id: updateId,
					message_thread_id: 900,
					date: now(),
					text,
					from,
					chat: { id: GROUP, type: "supergroup", title: "g" },
				},
			});
		expect((await comment(run + 70, { ...user(7), first_name: "aiden" }, "她是谁")).status).toBe(
			200,
		);
		expect((await comment(run + 71, user(42), "别理他")).status).toBe(200);
		const prompted = (text: string) => sent("/chat/completions").some((c) => c.body.includes(text));
		await waitFor(() => prompted("aiden：") && prompted("别理他"));
		const all = sent("/chat/completions")
			.map((c) => c.body)
			.join("\n");
		expect(all).toMatch(/aiden：[^"]*\\n她是谁/);
		expect(all).toMatch(/ta：[^"]*\\n别理他/);
		await waitFor(() => bodies("/sendMessage").slice(before).length > 0);
		for (const reply of bodies("/sendMessage").slice(before)) {
			expect(reply).toMatchObject({
				chat_id: String(GROUP),
				reply_parameters: { message_id: 900, allow_sending_without_reply: false },
			});
			expect(reply).not.toHaveProperty("message_thread_id");
		}
	});

	it("two chats", async () => {
		const before = sent("/sendMessage").length;
		expect((await telegramUpdate(run + 40, 42, "私聊这句")).status).toBe(200);
		const forwarded = await telegram({
			update_id: run + 41,
			message: {
				message_id: 950,
				date: now(),
				text: "群里这帖",
				is_automatic_forward: true,
				sender_chat: { id: CHANNEL, type: "channel", title: "c" },
				from: { id: 777000, is_bot: false, first_name: "Telegram" },
				chat: { id: GROUP, type: "supergroup", title: "g" },
			},
		});
		expect(forwarded.status).toBe(200);
		const replies = () => bodies("/sendMessage").slice(before);
		await waitFor(
			() =>
				replies().some((b) => b.text === "收到：私聊这句") &&
				replies().some((b) => b.text === "收到：群里这帖"),
		);
		for (const reply of replies())
			expect(reply.chat_id).toBe(reply.text === "收到：群里这帖" ? String(GROUP) : "42");
	});

	it("answers where the message is", async () => {
		const forwarded = await telegram({
			update_id: run + 42,
			message: {
				message_id: 960,
				date: now(),
				text: "落日",
				is_automatic_forward: true,
				sender_chat: { id: CHANNEL, type: "channel", title: "c" },
				from: { id: 777000, is_bot: false, first_name: "Telegram" },
				chat: { id: GROUP, type: "supergroup", title: "g" },
			},
		});
		expect(forwarded.status).toBe(200);
		await waitFor(() => bodies("/sendMessage").some((b) => b.text === "收到：落日"));
		expect((await telegramUpdate(run + 43, 42, "去回帖子")).status).toBe(200);
		await waitFor(() => bodies("/sendMessage").some((b) => b.text === "评论：好看"));
		expect(bodies("/sendMessage").find((b) => b.text === "评论：好看")).toMatchObject({
			chat_id: String(GROUP),
			reply_parameters: { message_id: 960 },
		});
	});
});

function message(eventId: string, text: string) {
	return {
		schema: "2.0",
		header: {
			event_id: eventId,
			event_type: "im.message.receive_v1",
			token: FEISHU_TOKEN,
			create_time: String(Date.now()),
		},
		event: {
			sender: { sender_id: { open_id: "ou_e2e" } },
			message: {
				message_id: `om-${eventId}`,
				chat_id: "oc_e2e",
				chat_type: "p2p",
				message_type: "text",
				content: JSON.stringify({ text }),
			},
		},
	};
}

describe("feishu webhook", () => {
	const post = (request: SignedRequest) =>
		fetch(`${dev.url}/webhooks/feishu`, { method: "POST", ...request });

	it("challenge", async () => {
		const response = await post(
			feishuRequest(
				{ type: "url_verification", challenge: "c-1", token: FEISHU_TOKEN },
				FEISHU_KEY,
			),
		);
		expect(await response.json()).toEqual({ challenge: "c-1" });
	});

	it("forged signature", async () => {
		const request = feishuRequest(message(`ev-forged-${run}`, "伪造"), FEISHU_KEY);
		const response = await post({
			...request,
			headers: { ...request.headers, "x-lark-signature": "forged" },
		});
		expect(response.status).toBe(403);
	});

	it("direct message", async () => {
		const before = sent("/im/v1/messages").length;
		const response = await post(feishuRequest(message(`ev-${run}`, "晚安"), FEISHU_KEY));
		expect(response.status).toBe(200);
		await waitFor(() => sent("/im/v1/messages").length > before);
		expect(bodies("/im/v1/messages").slice(before)).toMatchObject([
			{ receive_id: "oc_e2e", content: JSON.stringify({ text: "收到：晚安" }) },
		]);
		expect(sent("/chat/completions").some((c) => /\[#\d+ [^\]]+\] 晚安/.test(c.body))).toBe(true);
		expect(sent("/tenant_access_token/internal").length).toBeGreaterThan(0);
		expect(bodies(`/im/v1/messages/om-ev-${run}/reactions`)).toEqual([
			{ reaction_type: { emoji_type: "HUG" } },
		]);
	});
});

describe("discord gateway", () => {
	const identified = () => mock.gateway.frames.filter((frame) => frame.op === 2);

	it("connects on the cron and answers a direct message", async () => {
		expect((await dev.cron("* * * * *")).status).toBe(200);
		await waitFor(() => identified().length > 0);
		expect(identified()).toMatchObject([{ d: { token: "e2e-discord" } }]);
		const before = sent("/channels/dm-e2e/messages").length;
		mock.gateway.dispatch("MESSAGE_CREATE", {
			id: "dm-1",
			channel_id: "dm-e2e",
			type: 0,
			author: { id: "4242", username: "e2e", global_name: null },
			content: "早安",
			timestamp: new Date().toISOString(),
			mentions: [{ id: DISCORD_BOT, username: "vesper", global_name: null, bot: true }],
			attachments: [],
		});
		await waitFor(() => sent("/channels/dm-e2e/messages").length > before);
		expect(bodies("/channels/dm-e2e/messages").slice(before)).toMatchObject([
			{ content: "收到：早安", allowed_mentions: { parse: [] } },
		]);
		expect(
			sent(`/channels/dm-e2e/messages/dm-1/reactions/${encodeURIComponent("🤗")}/@me`),
		).toHaveLength(1);
		expect((await dev.cron("* * * * *")).status).toBe(200);
		expect(identified()).toHaveLength(1);
	});

	it("resume", async () => {
		const resumed = () => mock.gateway.frames.filter((frame) => frame.op === 6);
		mock.gateway.drop();
		await waitFor(() => resumed().length > 0);
		expect(resumed()).toEqual([
			{ op: 6, d: { token: "e2e-discord", session_id: "e2e-session", seq: 2 } },
		]);
		const before = sent("/channels/dm-e2e/messages").length;
		mock.gateway.dispatch("MESSAGE_CREATE", {
			id: "dm-2",
			channel_id: "dm-e2e",
			type: 0,
			author: { id: "4242", username: "e2e", global_name: null },
			content: "还在吗",
			timestamp: new Date().toISOString(),
			mentions: [],
			attachments: [],
		});
		await waitFor(() => sent("/channels/dm-e2e/messages").length > before);
		expect(bodies("/channels/dm-e2e/messages").slice(before)).toMatchObject([
			{ content: "收到：还在吗" },
		]);
		expect(identified()).toHaveLength(1);
	});
});

describe("routes", () => {
	it("health", async () => {
		const response = await fetch(`${dev.url}/health`);
		expect(response.status).toBe(200);
		expect(await response.json()).toEqual({ ok: true });
	});

	it("x callback needs a code from an owner", async () => {
		const missing = await fetch(`${dev.url}/x/callback?state=e2e.1`);
		expect(missing.status).toBe(400);
		expect(await missing.text()).toBe("X did not send a code");
		expect((await fetch(`${dev.url}/x/callback?state=stranger.1&code=c`)).status).toBe(404);
	});
});
