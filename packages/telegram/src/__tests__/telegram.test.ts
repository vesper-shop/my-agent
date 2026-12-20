import { afterAll, beforeAll, describe, expect, it, vi } from "vite-plus/test";
import type { MessageEntity } from "grammy/types";
import { createTelegram } from "..";
import type { Inbound } from "@my-agent/channels";
import { serveApi, type Api } from "@my-agent/core/testing";

let api: Api;
const refusals = new Map<string, object>();

const refusal = (error_code: number, description: string) => ({
	ok: false,
	error_code,
	description,
});

beforeAll(async () => {
	api = await serveApi((path) => {
		const refused = refusals.get(path);
		if (refused) {
			refusals.delete(path);
			return refused;
		}
		if (path.endsWith("/getMe"))
			return { ok: true, result: { id: 1, is_bot: true, first_name: "b", username: "b" } };
		if (path.endsWith("/sendMessage") || path.endsWith("/sendPhoto"))
			return { ok: true, result: { message_id: 99, date: 0, chat: { id: 42, type: "private" } } };
		if (path.endsWith("/getFile"))
			return {
				ok: true,
				result: { file_id: "big", file_unique_id: "u", file_path: "photos/1.jpg" },
			};
		if (path.startsWith("/file/")) return new Uint8Array([1, 2, 3]);
		return { ok: true, result: true };
	});
});

afterAll(() => api.close());

const telegram = () =>
	createTelegram({ token: "t", webhookSecret: "s", apiRoot: api.url, owners: ["42"] });

const owner = { id: 42, is_bot: false, first_name: "u" };
const group = { id: -100, type: "supergroup", title: "g" };
const channel = { id: -200, type: "channel", title: "c" };

function post(update: object, secret = "s") {
	return new Request("https://x/webhooks/telegram", {
		method: "POST",
		headers: { "content-type": "application/json", "x-telegram-bot-api-secret-token": secret },
		body: JSON.stringify({ update_id: 10, ...update }),
	});
}

const message = (fields: object) => ({
	message: { message_id: 7, date: 1700000000, text: "在吗", from: owner, ...fields },
});

async function receive(update: object) {
	const received: Inbound[] = [];
	const handle = telegram().webhook(async (inbound) => {
		received.push(inbound);
	});
	expect((await handle(post(update))).status).toBe(200);
	return received;
}

const inbound = { channel: "telegram", eventId: "10", messageId: "7", sentAt: 1700000000000 };
const plain = {
	attachment: null,
	quoted: null,
	origin: null,
	from: null,
	addressed: true,
	direct: true,
};
const said = (from: string) => ({
	attachment: null,
	quoted: null,
	origin: null,
	from,
	addressed: true,
	direct: false,
});
const dm = { chat: { id: 42, type: "private", first_name: "u" } };

describe("telegram", () => {
	it("private text", async () => {
		expect(await receive(message({ chat: { id: 42, type: "private", first_name: "u" } }))).toEqual([
			{
				...inbound,
				kind: "text",
				senderId: "42",
				chatId: "42",
				topic: null,
				thread: null,
				text: "在吗",
				...plain,
			},
		]);
	});

	it("photo", async () => {
		const size = (file_id: string, width: number) => ({
			file_id,
			file_unique_id: file_id,
			width,
			height: width,
		});
		const photo = message({
			...dm,
			text: undefined,
			caption: "今天的晚霞",
			photo: [size("small", 90), size("big", 1280)],
		});
		expect(await receive(photo)).toMatchObject([
			{ text: "今天的晚霞", attachment: { kind: "image", ref: "big" }, quoted: null },
		]);
	});

	it("sticker", async () => {
		const thumbnail = { file_id: "t", file_unique_id: "t", width: 128, height: 128 };
		const sticker = (is_animated: boolean, is_video: boolean, thumbed: boolean) =>
			message({
				...dm,
				text: undefined,
				sticker: {
					file_id: "s",
					file_unique_id: "k",
					type: "regular",
					width: 512,
					height: 512,
					is_animated,
					is_video,
					emoji: "😂",
					...(thumbed ? { thumbnail } : {}),
				},
			});
		expect(await receive(sticker(false, false, true))).toMatchObject([
			{ text: "", attachment: { kind: "sticker", emoji: "😂", ref: "s", key: "k" } },
		]);
		expect(await receive(sticker(true, false, true))).toMatchObject([{ attachment: { ref: "t" } }]);
		expect(await receive(sticker(false, true, false))).toMatchObject([
			{ attachment: { ref: null } },
		]);
	});

	it("quote", async () => {
		const reply = message({
			...dm,
			reply_to_message: { message_id: 5, date: 1700000000, chat: dm.chat, text: "早" },
		});
		expect(await receive(reply)).toMatchObject([{ quoted: "5" }]);
	});

	it("channel post", async () => {
		const forwarded = message({
			chat: group,
			text: "新帖子",
			is_automatic_forward: true,
			sender_chat: channel,
			forward_origin: { type: "channel", chat: channel, message_id: 31, date: 1700000000 },
			from: { id: 777000, is_bot: false, first_name: "Telegram" },
		});
		expect(await receive(forwarded)).toEqual([
			{
				...inbound,
				kind: "post",
				senderId: "-200",
				chatId: "-100",
				topic: null,
				thread: "7",
				text: "新帖子",
				...plain,
				direct: false,
				origin: "31",
			},
		]);
	});

	it("comment", async () => {
		const root = {
			message_id: 5,
			date: 1700000000,
			chat: group,
			text: "新帖子",
			is_automatic_forward: true,
			sender_chat: channel,
		};
		const comment = message({ chat: group, message_thread_id: 5, reply_to_message: root });
		expect(await receive(comment)).toEqual([
			{
				...inbound,
				kind: "text",
				senderId: "42",
				chatId: "-100",
				topic: null,
				thread: "5",
				text: "在吗",
				...said("u"),
			},
		]);
	});

	it("group chatter", async () => {
		const root = { message_id: 3, date: 1700000000, chat: group, text: "随便聊", from: owner };
		expect(await receive(message({ chat: group }))).toMatchObject([
			{ from: "u", addressed: false, thread: null, quoted: null },
		]);
		const reply = message({ chat: group, message_thread_id: 3, reply_to_message: root });
		expect(await receive(reply)).toMatchObject([
			{ from: "u", addressed: false, topic: null, thread: "3", quoted: "3" },
		]);
	});

	it("forum topic", async () => {
		const forum = { ...group, is_forum: true };
		const opened = {
			message_id: 9,
			date: 1700000000,
			chat: forum,
			from: owner,
			forum_topic_created: { name: "t", icon_color: 0 },
		};
		const inTopic = message({
			chat: forum,
			is_topic_message: true,
			message_thread_id: 9,
			reply_to_message: opened,
		});
		expect(await receive(inTopic)).toMatchObject([{ topic: "9", thread: null, quoted: null }]);
	});

	it("group addressed", async () => {
		const her = {
			message_id: 3,
			date: 1700000000,
			chat: group,
			text: "嗯",
			from: { id: 1, is_bot: true, first_name: "b" },
		};
		const addressed = [
			message({ chat: group, reply_to_message: her }),
			message({
				chat: group,
				text: "@B 在吗",
				entities: [{ type: "mention", offset: 0, length: 2 }],
			}),
			message({ chat: { ...group, is_forum: true }, is_topic_message: true, message_thread_id: 9 }),
		];
		for (const update of addressed)
			expect(await receive(update)).toMatchObject([
				{ kind: "text", chatId: "-100", addressed: true },
			]);
		const other = message({
			chat: group,
			text: "@c 在吗",
			entities: [{ type: "mention", offset: 0, length: 2 }],
		});
		expect(await receive(other)).toMatchObject([{ addressed: false }]);
	});

	it("other bots", async () => {
		const bot = { id: 5, is_bot: true, first_name: "x" };
		const her = {
			message_id: 3,
			date: 1700000000,
			chat: group,
			text: "嗯",
			from: { id: 1, is_bot: true, first_name: "b" },
		};
		expect(await receive(message({ chat: group, from: bot, reply_to_message: her }))).toEqual([]);
	});

	it("unreadable", async () => {
		const voice = { file_id: "v", file_unique_id: "v", duration: 3 };
		expect(await receive(message({ ...dm, text: undefined, voice }))).toMatchObject([
			{ text: "", attachment: { kind: "unreadable", what: "voice" } },
		]);
		const gif = { file_id: "g", file_unique_id: "g", width: 1, height: 1, duration: 1 };
		const document = { file_id: "g", file_unique_id: "g" };
		expect(
			await receive(message({ ...dm, text: undefined, caption: "哈", animation: gif, document })),
		).toMatchObject([{ text: "哈", attachment: { kind: "unreadable", what: "animation" } }]);
	});

	it("spoiler", async () => {
		const entities: MessageEntity[] = [{ type: "spoiler", offset: 4, length: 2 }];
		expect(await receive(message({ ...dm, text: "结局是他死了", entities }))).toMatchObject([
			{ text: "结局是他<spoiler>死了</spoiler>" },
		]);
	});

	it("frame of a gif or video", async () => {
		const thumbnail = { file_id: "t", file_unique_id: "t", width: 320, height: 180 };
		const gif = { file_id: "g", file_unique_id: "g", width: 1, height: 1, duration: 1, thumbnail };
		expect(await receive(message({ ...dm, text: undefined, animation: gif }))).toMatchObject([
			{ text: "", attachment: { kind: "frame", ref: "t", what: "animation" } },
		]);
		const note = { file_id: "n", file_unique_id: "n", length: 1, duration: 1, thumbnail };
		expect(await receive(message({ ...dm, text: undefined, video_note: note }))).toMatchObject([
			{ text: "", attachment: { kind: "frame", ref: "t", what: "video" } },
		]);
	});

	it("service message", async () => {
		expect(await receive(message({ ...dm, text: undefined, new_chat_title: "x" }))).toEqual([]);
	});

	it("user reaction", async () => {
		const reacted = {
			message_reaction: {
				chat: { id: 42, type: "private", first_name: "u" },
				message_id: 7,
				user: owner,
				date: 1700000000,
				old_reaction: [],
				new_reaction: [{ type: "emoji", emoji: "❤" }],
			},
		};
		expect(await receive(reacted)).toEqual([
			{ ...inbound, kind: "reaction", senderId: "42", chatId: "42", emoji: "❤" },
		]);
	});

	it("join request", async () => {
		const asked = {
			chat_join_request: {
				chat: channel,
				from: { id: 7, is_bot: false, first_name: "小", last_name: "明" },
				user_chat_id: 7,
				date: 1700000000,
			},
		};
		expect(await receive(asked)).toEqual([
			{
				kind: "join",
				channel: "telegram",
				senderId: "7",
				eventId: "10",
				chatId: "-200",
				name: "小 明",
			},
		]);
	});

	it("member changes", async () => {
		const user = { id: 7, is_bot: false, first_name: "小" };
		const change = (old: object, now: object) => ({
			chat_member: {
				chat: channel,
				from: user,
				date: 1700000000,
				old_chat_member: { user, ...old },
				new_chat_member: { user, ...now },
			},
		});
		const left = { status: "left" };
		const member = { status: "member" };
		const muted = { status: "restricted", is_member: true };
		expect(await receive(change(left, member))).toEqual([
			{
				kind: "member",
				channel: "telegram",
				senderId: "7",
				eventId: "10",
				chatId: "-200",
				inside: true,
			},
		]);
		expect(await receive(change(member, { status: "kicked", until_date: 0 }))).toMatchObject([
			{ kind: "member", inside: false },
		]);
		expect(await receive(change(member, muted))).toEqual([]);
	});

	it("wrong secret", async () => {
		const handle = telegram().webhook(async () => {});
		expect((await handle(post({}, "x"))).status).toBe(401);
	});

	it("comments go under their post", async () => {
		expect(
			await telegram().channel.send({ chatId: "-100", topic: null, post: "5" }, "看到了", "7"),
		).toBe("99");
		expect(api.bodies("/bott/sendMessage").at(-1)).toEqual({
			chat_id: "-100",
			text: "看到了",
			reply_parameters: { message_id: 5, allow_sending_without_reply: false },
		});
	});

	it("forum topic", async () => {
		await telegram().channel.send({ chatId: "-100", topic: "9", post: null }, "嗯", "7");
		expect(api.bodies("/bott/sendMessage").at(-1)).toEqual({
			chat_id: "-100",
			text: "嗯",
			message_thread_id: 9,
			reply_parameters: { message_id: 7, allow_sending_without_reply: true },
		});
	});

	it("typing", async () => {
		const before = api.bodies("/bott/sendChatAction").length;
		await telegram().channel.typing({ chatId: "-100", topic: null, post: "5" });
		await telegram().channel.typing({ chatId: "-100", topic: "9", post: null });
		expect(api.bodies("/bott/sendChatAction").slice(before)).toEqual([
			{ chat_id: "-100", action: "typing", message_thread_id: 9 },
		]);
	});

	it("photo", async () => {
		expect(
			await telegram().channel.photo(
				{ chatId: "42", topic: null, post: null },
				new Blob(["jpeg-bytes"]),
				"7",
			),
		).toBe("99");
		const call = api.calls.findLast((c) => c.path === "/bott/sendPhoto");
		expect(call?.body).toContain("filename=drawing.jpg");
		expect(call?.body).toContain("jpeg-bytes");
		expect(call?.body).toContain('"message_id":7');
	});

	it("publishes a picture with its text as caption", async () => {
		expect(await telegram().channel.publish("@c", "今天的面", new Blob(["jpeg-bytes"]))).toEqual({
			id: "99",
			refused: null,
		});
		const call = api.calls.findLast((c) => c.path === "/bott/sendPhoto");
		expect(call?.body).toContain("jpeg-bytes");
		expect(call?.body).toContain("今天的面");
	});

	it("send quote", async () => {
		await telegram().channel.send({ chatId: "42", topic: null, post: null }, "早", "5");
		expect(api.bodies("/bott/sendMessage").at(-1)).toMatchObject({
			reply_parameters: { message_id: 5 },
		});
	});

	it("unsend", async () => {
		await telegram().channel.unsend("42", "99");
		expect(api.bodies("/bott/deleteMessage")).toEqual([{ chat_id: "42", message_id: 99 }]);
	});

	it("image", async () => {
		const image = await telegram().channel.image("big");
		expect(image.type).toBe("image/jpeg");
		expect([...new Uint8Array(await image.arrayBuffer())]).toEqual([1, 2, 3]);
		expect(api.calls.at(-1)).toMatchObject({ path: "/file/bott/photos/1.jpg" });
	});

	it("approve says whether they are in", async () => {
		const path = "/bott/approveChatJoinRequest";
		const { channel } = telegram();
		refusals.set(path, refusal(400, "Bad Request: USER_ALREADY_PARTICIPANT"));
		expect(await channel.approve("-200", "6")).toBe(true);
		refusals.set(path, refusal(400, "Bad Request: HIDE_REQUESTER_MISSING"));
		expect(await channel.approve("-200", "7")).toBe(false);
		refusals.set(path, refusal(403, "Forbidden: not enough rights"));
		await expect(channel.approve("-200", "8")).rejects.toThrow("not enough rights");
		expect(await channel.approve("-200", "9")).toBe(true);
		expect(api.bodies("/bott/approveChatJoinRequest")).toEqual(
			["6", "7", "8", "9"].map((id) => ({ chat_id: "-200", user_id: Number(id) })),
		);
	});

	it("decline", async () => {
		await telegram().channel.decline("-200", "7");
		const path = "/bott/declineChatJoinRequest";
		refusals.set(path, refusal(400, "Bad Request: HIDE_REQUESTER_MISSING"));
		await telegram().channel.decline("-200", "8");
		refusals.set(path, refusal(403, "Forbidden: not enough rights"));
		await expect(telegram().channel.decline("-200", "9")).rejects.toThrow("not enough rights");
		expect(api.bodies("/bott/declineChatJoinRequest")).toEqual([
			{ chat_id: "-200", user_id: 7 },
			{ chat_id: "-200", user_id: 8 },
			{ chat_id: "-200", user_id: 9 },
		]);
	});

	it("remove", async () => {
		await telegram().channel.remove("-200", "7");
		expect(api.bodies("/bott/unbanChatMember")).toEqual([{ chat_id: "-200", user_id: 7 }]);
	});

	it("publishes text, and says when Telegram refuses it", async () => {
		const { channel } = telegram();
		expect(await channel.publish("@c", "早", null)).toEqual({ id: "99", refused: null });
		expect(api.bodies("/bott/sendMessage").at(-1)).toEqual({ chat_id: "@c", text: "早" });
		refusals.set("/bott/sendMessage", refusal(403, "Forbidden: bot is not a member"));
		expect(await channel.publish("@c", "早", null)).toEqual({
			id: null,
			refused: "Forbidden: bot is not a member",
		});
		refusals.set("/bott/sendMessage", refusal(500, "Internal Server Error"));
		await expect(channel.publish("@c", "早", null)).rejects.toThrow("Internal Server Error");
	});

	it("sticker", async () => {
		await telegram().channel.sticker(
			{ chatId: "42", topic: null, post: null },
			"https://s/a.webp",
			"7",
		);
		expect(api.bodies("/bott/sendSticker").at(-1)).toEqual({
			chat_id: "42",
			sticker: "https://s/a.webp",
			reply_parameters: { message_id: 7, allow_sending_without_reply: true },
		});
	});

	it("image without a path", async () => {
		refusals.set("/bott/getFile", { ok: true, result: { file_id: "gone", file_unique_id: "g" } });
		await expect(telegram().channel.image("gone")).rejects.toThrow(
			"Telegram file gone has no path",
		);
	});

	it("several spoilers", async () => {
		const entities: MessageEntity[] = [
			{ type: "spoiler", offset: 0, length: 1 },
			{ type: "bold", offset: 1, length: 1 },
			{ type: "spoiler", offset: 2, length: 1 },
		];
		expect(await receive(message({ ...dm, text: "甲乙丙", entities }))).toMatchObject([
			{ text: "<spoiler>甲</spoiler>乙<spoiler>丙</spoiler>" },
		]);
	});

	it("drops anonymous and removed reactions", async () => {
		const reaction = (fields: object) => ({
			message_reaction: {
				chat: group,
				message_id: 7,
				date: 1700000000,
				old_reaction: [],
				new_reaction: [{ type: "emoji", emoji: "❤" }],
				...fields,
			},
		});
		expect(await receive(reaction({ actor_chat: channel }))).toEqual([]);
		expect(
			await receive(
				reaction({ user: owner, old_reaction: [{ type: "emoji", emoji: "❤" }], new_reaction: [] }),
			),
		).toEqual([]);
	});

	it("reaction", async () => {
		await telegram().channel.react("42", "7", "hug");
		expect(api.bodies("/bott/setMessageReaction")).toEqual([
			{ chat_id: "42", message_id: 7, reaction: [{ type: "emoji", emoji: "🤗" }] },
		]);
	});
});

describe("telegram menu", () => {
	it("still listens when the menu cannot be registered", async () => {
		const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
		refusals.set("/bott/setMyCommands", refusal(400, "Bad Request: chat not found"));
		expect(await receive(message(dm))).toMatchObject([{ kind: "text" }]);
		expect(warn.mock.lastCall?.[0]).toBe("Telegram command menu not registered");
		warn.mockRestore();
	});
});

describe("telegram commands", () => {
	const typed = (text: string, fields: object = dm) =>
		message({
			text,
			entities: [{ type: "bot_command", offset: 0, length: text.split(" ")[0]?.length }],
			...fields,
		});

	it("owner command in a private chat", async () => {
		expect(await receive(typed("/status"))).toEqual([
			{
				kind: "command",
				channel: "telegram",
				senderId: "42",
				eventId: "10",
				chatId: "42",
				topic: null,
				quote: null,
				name: "status",
				args: "",
			},
		]);
	});

	it("passes on what follows the command", async () => {
		const [received] = await receive(typed("/decline  123 "));
		expect(received).toMatchObject({ kind: "command", name: "decline", args: "123" });
	});

	it("addressed to this bot in a group, replying to the command", async () => {
		const [received] = await receive(typed("/HELP@b now", { chat: group }));
		expect(received).toMatchObject({
			kind: "command",
			name: "help",
			chatId: "-100",
			topic: null,
			quote: "7",
		});
	});

	it("stays an ordinary message otherwise", async () => {
		const stranger = { id: 7, is_bot: false, first_name: "s" };
		for (const update of [
			typed("/status", { chat: { id: 7, type: "private", first_name: "s" }, from: stranger }),
			typed("/status@other"),
			typed("/unknown"),
			message({
				...dm,
				text: "看 /status",
				entities: [{ type: "bot_command", offset: 2, length: 7 }],
			}),
		])
			expect((await receive(update)).map((m) => m.kind)).toEqual(["text"]);
	});

	it("registers the menu for the owners' chats only", () => {
		expect(api.bodies("/setMyCommands").at(-1)).toEqual({
			commands: [
				{ command: "status", description: "查看模型、作息与待办任务" },
				{ command: "help", description: "列出可用命令" },
				{ command: "x", description: "获取 X 登录链接" },
				{ command: "members", description: "查看申请人和成员，可加名字、TG id 或 X 用户名筛选" },
				{ command: "approve", description: "通过一位申请人：/approve <TG id>" },
				{ command: "decline", description: "拒绝一位申请人并清掉记录：/decline <TG id>" },
				{ command: "remove", description: "把一位成员移出频道并清掉记录：/remove <TG id>" },
			],
			scope: { type: "chat", chat_id: 42 },
		});
	});
});
