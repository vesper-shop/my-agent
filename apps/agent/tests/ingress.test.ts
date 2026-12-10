import { beforeEach, describe, expect, it, vi } from "vite-plus/test";
import type { InboundCommand, InboundMessage } from "@my-agent/channels";

const receive = vi.fn();
const status = vi.fn(async () => "模型：m");
const get = vi.fn(() => ({ receive, status }));
const send = vi.fn();

vi.mock("cloudflare:workers", () => ({ waitUntil: (work: Promise<void>) => work }));
vi.mock("void/env", () => ({
	env: { OWNERS: { "telegram:42": "me", "telegram:-100": "group" } },
}));
vi.mock("#durable/companion", () => ({ Companion: { get } }));
vi.mock("#channels", () => ({ channel: () => ({ send }) }));

const { deliver } = await import("#ingress");

const message = (senderId: string, chatId = senderId, addressed = true): InboundMessage => ({
	kind: "text",
	channel: "telegram",
	senderId,
	eventId: "1",
	messageId: "1",
	address: { chatId, replyTo: null },
	text: "hi",
	attachment: null,
	quoted: null,
	thread: null,
	origin: null,
	from: null,
	addressed,
	direct: chatId === senderId,
	sentAt: 0,
});

describe("deliver", () => {
	beforeEach(() => vi.clearAllMocks());

	it("owner", async () => {
		await deliver(message("42"));
		expect(get).toHaveBeenCalledWith("me");
		expect(receive).toHaveBeenCalledWith(message("42"));
	});

	it("listed group", async () => {
		await deliver(message("7", "-100", false));
		await deliver(message("42", "-100", false));
		expect(get.mock.calls).toEqual([["group"], ["group"]]);
	});

	it("unlisted group", async () => {
		await deliver(message("42", "-200", false));
		expect(get).not.toHaveBeenCalled();
		await deliver(message("42", "-200", true));
		expect(get).toHaveBeenCalledWith("me");
	});

	it("drops strangers", async () => {
		await deliver(message("7"));
		expect(get).not.toHaveBeenCalled();
	});

	const command = (name: InboundCommand["name"], senderId = "42"): InboundCommand => ({
		kind: "command",
		channel: "telegram",
		senderId,
		eventId: "1",
		address: { chatId: senderId, replyTo: null },
		name,
	});

	it("answers commands without waking the companion", async () => {
		await deliver(command("status"));
		expect(get).toHaveBeenCalledWith("me");
		expect(send).toHaveBeenLastCalledWith({ chatId: "42", replyTo: null }, "模型：m", null);
		await deliver(command("help"));
		expect(send.mock.lastCall?.[1]).toContain("/status");
		expect(receive).not.toHaveBeenCalled();
	});

	it("drops commands from a sender not in OWNERS", async () => {
		await deliver(command("status", "7"));
		expect(get).not.toHaveBeenCalled();
		expect(send).not.toHaveBeenCalled();
	});
});
