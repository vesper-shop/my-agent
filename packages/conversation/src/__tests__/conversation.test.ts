import type { Channel, InboundReaction, InboundText } from "@my-agent/channels";
import { nodeSql } from "@my-agent/core/testing";
import { describe, expect, it } from "vite-plus/test";
import { createConversation, type Logged } from "../index";

const DM = "telegram:42";
const GROUP = "telegram:-100";

function setup(sql = nodeSql(), wait: ((ms: number) => Promise<void>) | null = null) {
	const calls: [string, ...unknown[]][] = [];
	const logged: Logged[] = [];
	let next = 500;
	const channel: Channel = {
		send: async (to, text, quote) => {
			calls.push(["send", to, text, quote]);
			return String(next++);
		},
		sticker: async (to, url) => {
			calls.push(["sticker", to, url]);
			return "s1";
		},
		photo: async (to, image) => {
			calls.push(["photo", to, await image.text()]);
			return "p1";
		},
		typing: async (to) => {
			calls.push(["typing", to]);
		},
		react: async (chatId, messageId, reaction) => {
			calls.push(["react", chatId, messageId, reaction]);
		},
		unsend: async (chatId, messageId) => {
			calls.push(["unsend", chatId, messageId]);
		},
		image: async () => new Blob(),
	};
	const conversation = createConversation({
		sql,
		channel: () => channel,
		log: (message) => logged.push(message) > 0,
		clock: () => 1000,
		wait,
	});
	return { sql, calls, logged, conversation };
}

const text = (fields: Partial<InboundText>): InboundText => ({
	kind: "text",
	channel: "telegram",
	senderId: "42",
	eventId: "1",
	messageId: "1",
	sentAt: 0,
	chatId: "42",
	topic: null,
	thread: null,
	text: "在吗",
	attachment: null,
	quoted: null,
	origin: null,
	from: null,
	addressed: true,
	direct: true,
	...fields,
});

const inGroup = (eventId: string, messageId: string, fields: Partial<InboundText>) =>
	text({
		eventId,
		messageId,
		chatId: "-100",
		direct: false,
		...fields,
	});

const say = { typingMs: 0, thinkingMs: 0, to: null };

describe("conversation", () => {
	it("typing", async () => {
		const waits: number[] = [];
		const { calls, conversation } = setup(nodeSql(), async (ms) => void waits.push(ms));
		conversation.receive(text({}), null, []);
		await conversation.say({ text: "在", typingMs: 9000, thinkingMs: 500, to: null });
		expect(waits[0]).toBe(500);
		expect(waits.slice(1).reduce((sum, ms) => sum + ms, 0)).toBe(9000);
		expect(calls.map(([name]) => name)).toEqual([...waits.slice(1).map(() => "typing"), "send"]);
	});

	it("chat tag", () => {
		const { conversation } = setup();
		expect(conversation.receive(text({}), null, [])).toMatchObject({ chat: DM });
		expect(conversation.receive(inGroup("2", "7", {}), null, [])).toMatchObject({ chat: GROUP });
	});

	it("answered chat", async () => {
		const { conversation, calls } = setup();
		const dm = conversation.receive(text({}), null, []);
		const group = conversation.receive(inGroup("2", "7", {}), null, []);
		if (!dm || !group || dm.ref === null || group.ref === null) throw new Error("not logged");
		conversation.begin(DM);
		await conversation.say({ text: "群里", ...say, to: group.ref });
		conversation.begin(GROUP);
		await conversation.say({ text: "私聊", ...say, to: dm.ref });
		await conversation.say({ text: "主动", ...say });
		expect(calls).toEqual([
			["send", { chatId: "-100", topic: null, post: null }, "群里", "7"],
			["send", { chatId: "42", topic: null, post: null }, "私聊", null],
			["send", { chatId: "42", topic: null, post: null }, "主动", null],
		]);
	});

	it("places", async () => {
		const { conversation, calls } = setup();
		const ref = (fields: Partial<InboundText> & { eventId: string; messageId: string }) => {
			const event = conversation.receive(
				inGroup(fields.eventId, fields.messageId, fields),
				null,
				[],
			);
			if (event === null || event.ref === null) throw new Error("not logged");
			return event.ref;
		};
		const refs = [
			ref({ eventId: "1", messageId: "900", kind: "post", thread: "900" }),
			ref({ eventId: "2", messageId: "901", thread: "900" }),
			ref({ eventId: "3", messageId: "902", thread: "880" }),
			ref({ eventId: "4", messageId: "903", topic: "9" }),
			ref({ eventId: "5", messageId: "904", chatId: "-300", thread: "900" }),
		];
		expect(refs.map((to) => conversation.where(to))).toEqual([
			{ comment: true },
			{ comment: true },
			{ comment: false },
			{ comment: false },
			{ comment: false },
		]);
		for (const to of refs) await conversation.say({ text: "嗯", ...say, to });
		expect(calls).toEqual([
			["send", { chatId: "-100", topic: null, post: "900" }, "嗯", "900"],
			["send", { chatId: "-100", topic: null, post: "900" }, "嗯", "901"],
			["send", { chatId: "-100", topic: null, post: null }, "嗯", "902"],
			["send", { chatId: "-100", topic: "9", post: null }, "嗯", "903"],
			["send", { chatId: "-300", topic: null, post: null }, "嗯", "904"],
		]);
		expect(conversation.where(refs.length + 1)).toEqual({ comment: true });
	});

	it("nowhere", async () => {
		const { conversation } = setup();
		conversation.receive(inGroup("1", "7", {}), null, []);
		await expect(conversation.say({ text: "hi", ...say })).rejects.toThrow("No direct chat");
		await expect(conversation.say({ text: "hi", ...say, to: 99 })).rejects.toThrow(
			"No message #99",
		);
		expect(conversation.where(null)).toBeNull();
		expect(conversation.where(99)).toBeNull();
	});

	it("home", () => {
		const { conversation } = setup();
		expect(conversation.home()).toBeNull();
		conversation.receive(inGroup("1", "7", {}), null, []);
		expect(conversation.home()).toBeNull();
		conversation.receive(text({ eventId: "2", sentAt: 1 }), null, []);
		conversation.receive(text({ eventId: "3", chatId: "43", sentAt: 2 }), null, []);
		expect(conversation.home()).toBe("telegram:43");
	});

	it("quote", async () => {
		const { conversation, calls } = setup();
		const mine = conversation.receive(text({ messageId: "5" }), null, []);
		if (!mine || mine.ref === null) throw new Error("not logged");
		conversation.receive(inGroup("2", "5", { text: "同号" }), null, []);
		const quoted = conversation.receive(
			text({ eventId: "3", messageId: "6", quoted: "5" }),
			null,
			[],
		);
		if (!quoted || quoted.ref === null) throw new Error("not logged");
		expect(quoted.text).toContain("在吗");
		expect(quoted.text).not.toContain("同号");
		await conversation.say({ text: "x", ...say, to: mine.ref });
		await conversation.say({ text: "y", ...say, to: mine.ref });
		await conversation.say({ text: "z", ...say, to: quoted.ref });
		expect(calls).toEqual([
			["send", { chatId: "42", topic: null, post: null }, "x", "5"],
			["send", { chatId: "42", topic: null, post: null }, "y", null],
			["send", { chatId: "42", topic: null, post: null }, "z", null],
		]);
	});

	it("unsend", async () => {
		const { conversation, calls } = setup();
		const dm = conversation.receive(text({}), null, []);
		const group = conversation.receive(inGroup("2", "7", {}), null, []);
		if (!dm || !group) throw new Error("not logged");
		await conversation.say({ text: "私聊", ...say, to: dm.ref });
		await conversation.say({ text: "群里", ...say, to: group.ref });
		conversation.begin(DM);
		expect(await conversation.unsend()).toContain("「群里」");
		expect(calls.at(-1)).toEqual(["unsend", "-100", "501"]);
	});

	it("photo", async () => {
		const { conversation, calls } = setup();
		conversation.receive(text({}), null, []);
		await conversation.photo(new Blob(["jpeg"]), "（画了一张简笔画：猫）", null);
		expect(calls).toEqual([["photo", { chatId: "42", topic: null, post: null }, "jpeg"]]);
		expect(await conversation.unsend()).toContain("简笔画");
		expect(calls.at(-1)).toEqual(["unsend", "42", "p1"]);
	});

	it("sticker", async () => {
		const { conversation, calls } = setup();
		conversation.receive(text({}), null, []);
		const group = conversation.receive(inGroup("2", "7", {}), null, []);
		if (!group) throw new Error("not logged");
		await conversation.sticker("s.webp", "（表情包：开心）", group.ref);
		expect(calls).toEqual([["sticker", { chatId: "-100", topic: null, post: null }, "s.webp"]]);
		expect(conversation.receive(inGroup("3", "8", { quoted: "s1" }), null, [])).toMatchObject({
			text: expect.stringContaining("（表情包：开心）"),
		});
		expect(await conversation.unsend()).toContain("（表情包：开心）");
		expect(calls.at(-1)).toEqual(["unsend", "-100", "s1"]);
	});

	it("react", async () => {
		const { conversation, calls } = setup();
		const dm = conversation.receive(text({}), null, []);
		conversation.receive(inGroup("2", "7", {}), null, []);
		if (!dm || dm.ref === null) throw new Error("not logged");
		conversation.begin(GROUP);
		await conversation.reactTo(GROUP, "7", "heart");
		await conversation.react("hug", dm.ref);
		await expect(conversation.react("hug", 99)).rejects.toThrow("No message #99");
		expect(calls).toEqual([
			["react", "-100", "7", "heart"],
			["react", "42", "1", "hug"],
		]);
	});

	it("reaction chat", async () => {
		const { conversation } = setup();
		conversation.receive(text({}), null, []);
		await conversation.say({ text: "hi", ...say });
		const reaction = (fields: Partial<InboundReaction>): InboundReaction => ({
			kind: "reaction",
			channel: "telegram",
			senderId: "42",
			eventId: "9",
			messageId: "500",
			chatId: null,
			emoji: "❤",
			sentAt: 0,
			...fields,
		});
		expect(conversation.receive(reaction({ chatId: "-100" }), null, [])).toMatchObject({
			chat: GROUP,
		});
		expect(conversation.receive(reaction({ eventId: "10" }), null, [])).toMatchObject({
			chat: DM,
			text: expect.stringContaining("你说的「hi」"),
		});
		expect(
			conversation.receive(reaction({ eventId: "11", messageId: "404" }), null, []),
		).toMatchObject({ chat: null });
	});

	it("direct", () => {
		const { conversation, sql } = setup();
		conversation.receive(text({}), null, []);
		conversation.receive(inGroup("2", "7", {}), null, []);
		expect(conversation.direct()).toBeNull();
		conversation.begin(GROUP);
		expect(conversation.direct()).toBe(false);
		conversation.begin(DM);
		expect(conversation.direct()).toBe(true);
		conversation.begin("x");
		expect(conversation.direct()).toBeNull();
		expect(sql.exec("SELECT count(*) AS n FROM chats").toArray()).toEqual([{ n: 2 }]);
		expect(conversation.where(null)).toEqual({ comment: false });
	});

	it("logs who spoke", async () => {
		const { conversation, logged } = setup();
		const heard = conversation.receive(inGroup("1", "7", { from: "小林", text: "好累" }), null, []);
		conversation.receive(inGroup("2", "8", {}), null, []);
		conversation.begin(GROUP);
		await conversation.say({ ...say, text: "抱抱", to: heard ? heard.ref : null });
		expect(logged.map((m) => [m.role, m.from])).toEqual([
			["user", "小林"],
			["user", null],
			["assistant", null],
		]);
	});
});
