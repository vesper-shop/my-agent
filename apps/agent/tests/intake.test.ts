import type { Channel, InboundMessage, InboundText } from "@my-agent/channels";
import { createConversation } from "@my-agent/conversation";
import { nodeSql } from "@my-agent/core/testing";
import { createEvents } from "@my-agent/events";
import { createPersona } from "@my-agent/persona";
import { describe, expect, it } from "vite-plus/test";
import character from "#companion/character.md?raw";
import { createIntake, type Heard } from "#companion/intake";

const channel: Channel = {
	send: async () => "1",
	publish: async () => ({ id: "1", refused: null }),
	sticker: async () => {},
	photo: async () => "2",
	typing: async () => {},
	react: async () => {},
	unsend: async () => {},
	image: async () => new Blob(),
};

function setup() {
	const sql = nodeSql();
	const conversation = createConversation({
		sql,
		channel: () => channel,
		log: () => true,
		clock: () => 0,
		wait: null,
	});
	const events = createEvents({ sql, timezone: "Asia/Shanghai", theirs: "Asia/Shanghai" });
	const persona = createPersona({
		character,
		theirs: null,
		store: { load: async () => null, save: async () => {} },
		decide: null,
		say: async () => {},
		room: () => "chat",
		clock: Date.now,
		random: () => 0.5,
	});
	const heard: Heard[] = [];
	const woke: number[] = [];
	const intake = createIntake({
		conversation,
		events,
		persona,
		recent: () => [],
		look: async () => "",
		links: async () => [],
		delay: () => 3000,
		wake: async (delay) => void woke.push(delay),
		tick: async () => {},
		mine: (origin) => origin === "31",
		perceive: async (_id, h) => void heard.push(h),
	});
	return { intake, events, heard, woke };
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
	address: { chatId: "42", replyTo: null },
	text: "在吗",
	attachment: null,
	quoted: null,
	thread: null,
	origin: null,
	from: null,
	addressed: true,
	direct: true,
});
const group = (eventId: string, messageId: string): InboundText => ({
	...dm(eventId, messageId),
	address: { chatId: "-100", replyTo: messageId },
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

	it("per chat", async () => {
		const { intake, events } = setup();
		await intake.read(group("1", "7"), false);
		await intake.read(dm("2", "5"), false);
		expect(events.queued("telegram:42")).toMatchObject({ chat: "telegram:-100" });
	});

	it("own post", async () => {
		const { intake, events, heard } = setup();
		await intake.read({ ...group("1", "9"), kind: "post", origin: "31" }, false);
		expect(events.queued(null)).toBeNull();
		expect(heard).toEqual([]);
	});

	it("no senses", async () => {
		const { intake, woke } = setup();
		await intake.perceive({ text: "在吗", addressed: true, at: null });
		expect(woke).toEqual([3000]);
	});
});
