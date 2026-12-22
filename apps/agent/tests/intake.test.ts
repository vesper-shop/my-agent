import type { Channel, InboundMessage, InboundText } from "@my-agent/channels";
import { createConversation } from "@my-agent/conversation";
import { nodeSql } from "@my-agent/core/testing";
import { createEvents } from "@my-agent/events";
import type { Decide } from "@my-agent/decide";
import { createPersona } from "@my-agent/persona";
import { jev } from "@my-agent/persona/testing";
import { describe, expect, it } from "vite-plus/test";
import character from "#companion/character.md?raw";
import { createIntake, type Heard } from "#companion/intake";

function setup(decide: Decide | null = null) {
	const reacted: string[] = [];
	const channel: Channel = {
		send: async () => "1",
		sticker: async () => "3",
		photo: async () => "2",
		typing: async () => {},
		react: async (_chat, messageId, reaction) => void reacted.push(`${messageId}:${reaction}`),
		unsend: async () => {},
		image: async () => new Blob(),
	};
	const sql = nodeSql();
	const logged = new Set<string>();
	const conversation = createConversation({
		sql,
		channel: () => channel,
		log: ({ id }) => {
			if (logged.has(id)) return false;
			logged.add(id);
			return true;
		},
		clock: () => 0,
		wait: null,
	});
	const events = createEvents({ sql, timezone: "Asia/Shanghai", theirs: "Asia/Shanghai" });
	const persona = createPersona({
		character,
		theirs: null,
		store: { load: async () => null, save: async () => {} },
		decide,
		say: async () => {},
		room: () => "chat",
		clock: Date.now,
		random: () => 0.5,
	});
	const heard: Heard[] = [];
	const woke: number[] = [];
	const looked: string[] = [];
	const linked: string[] = [];
	const weighed: string[] = [];
	const intake = createIntake({
		conversation,
		events,
		persona,
		recent: () => [],
		look: async (_name, ref) => {
			looked.push(ref);
			return "一张晚霞";
		},
		sticker: async (_name, ref, key) => {
			looked.push(`${ref}:${key}`);
			return "一只举牌的猫";
		},
		links: async (text) => {
			linked.push(text);
			return [];
		},
		delay: () => 3000,
		wake: async (delay) => void woke.push(delay),
		tick: async () => {},
		mine: (origin) => origin === "31",
		weigh: async (id) => void weighed.push(id),
		perceive: async (_id, h) => void heard.push(h),
	});
	return { intake, persona, events, heard, woke, looked, linked, reacted, weighed };
}

const base: Pick<InboundMessage, "channel" | "senderId" | "sentAt"> = {
	channel: "telegram",
	senderId: "42",
	sentAt: 0,
};
const dm = (eventId: string, messageId: string): InboundText => ({
	...base,
	kind: "text",
	eventId,
	messageId,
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
});
const group = (eventId: string, messageId: string): InboundText => ({
	...dm(eventId, messageId),
	chatId: "-100",
	direct: false,
});

describe("intake", () => {
	it("perceive target", async () => {
		const { intake, heard } = setup();
		await intake.read(dm("1", "5"), false);
		await intake.read(group("2", "7"), false);
		expect(heard.map((h) => h.at)).toEqual([
			{ chat: "telegram:42", messageId: "5" },
			{ chat: "telegram:-100", messageId: "7" },
		]);
	});

	it("reaction", async () => {
		const { intake, heard } = setup();
		await intake.read(
			{ ...base, kind: "reaction", eventId: "3", messageId: "1", chatId: "42", emoji: "❤" },
			false,
		);
		expect(heard).toMatchObject([{ at: null, addressed: true }]);
	});

	it("contact", async () => {
		const { intake, persona, heard } = setup();
		const samples = async () => (await persona.inspect()).snapshot.user.samples;
		await intake.read({ ...group("1", "7"), from: "Ann" }, false);
		await intake.read({ ...group("2", "8"), kind: "post" }, false);
		await intake.read({ ...group("3", "9"), addressed: false }, false);
		expect(await samples()).toBe(0);
		await intake.read(group("4", "10"), false);
		expect(await samples()).toBe(1);
		expect(heard.map((h) => h.from)).toEqual(["Ann", null, null, null]);
	});

	it("per chat", async () => {
		const { intake, events } = setup();
		await intake.read(group("1", "7"), false);
		await intake.read(dm("2", "5"), false);
		expect(events.queued("telegram:42")).toMatchObject({ chat: "telegram:-100" });
	});

	it("weighs only direct words", async () => {
		const { intake, weighed } = setup();
		await intake.read(dm("1", "5"), false);
		await intake.read(group("2", "7"), false);
		await intake.read(
			{ ...base, kind: "reaction", eventId: "3", messageId: "1", chatId: "42", emoji: "❤" },
			false,
		);
		expect(weighed).toHaveLength(1);
	});

	it("repeated event", async () => {
		const { intake, heard } = setup();
		await intake.read(dm("1", "5"), false);
		await intake.read(dm("1", "5"), false);
		expect(heard).toHaveLength(1);
	});

	it("own post", async () => {
		const { intake, events, heard } = setup();
		await intake.read({ ...group("1", "9"), kind: "post", origin: "31" }, false);
		expect(events.queued(null)).toBeNull();
		expect(heard).toEqual([]);
	});

	it("no senses", async () => {
		const { intake, woke } = setup();
		await intake.perceive({ text: "在吗", addressed: true, from: null, at: null });
		expect(woke).toEqual([3000]);
	});

	it("looks at images and links when senses are on", async () => {
		const { intake, looked, linked, events } = setup();
		await intake.read({ ...dm("1", "5"), attachment: { kind: "image", ref: "photo-1" } }, true);
		await intake.read(
			{ ...dm("2", "6"), attachment: { kind: "sticker", emoji: null, ref: null, key: "a" } },
			true,
		);
		await intake.read(
			{ ...dm("3", "7"), attachment: { kind: "sticker", emoji: "😂", ref: "thumb", key: "b" } },
			true,
		);
		expect(looked).toEqual(["photo-1", "thumb:b"]);
		expect(linked).toEqual(["在吗", "在吗", "在吗"]);
		expect(events.queued(null)?.input).toContain("（发来一个表情包：😂，画的是一只举牌的猫）");
		expect(events.queued(null)).toMatchObject({ chat: "telegram:42" });
	});

	it("wakes at once for risk and answers gestures", async () => {
		const { intake, woke, reacted } = setup(async () =>
			jev({ emotion: { sadness: 1 }, intensity: 4, risk: 1, gesture: { heart: 1 } }),
		);
		const at = { chat: "telegram:42", messageId: "5" };
		await intake.read(dm("1", "5"), false);
		await intake.perceive({ text: "不想活了", addressed: true, from: null, at });
		expect(woke).toEqual([0]);
		expect(reacted).toEqual(["5:heart"]);
	});

	it("waits out a missed perception", async () => {
		const { intake, woke } = setup();
		const heard: Heard = { text: "在吗", addressed: true, from: null, at: null };
		await intake.missed({ ...heard, addressed: false });
		expect(woke).toEqual([]);
		await intake.missed(heard);
		expect(woke).toEqual([3000]);
	});
});
