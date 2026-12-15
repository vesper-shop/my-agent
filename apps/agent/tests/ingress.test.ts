import { beforeEach, describe, expect, it, vi } from "vite-plus/test";
import type { InboundCommand, InboundJoin, InboundMessage } from "@my-agent/channels";

const receive = vi.fn();
const admit = vi.fn();
const knock = vi.fn();
const status = vi.fn(async () => "模型：m");
const xLogin = vi.fn(
	async (redirect: string) => `https://x.com/i/oauth2/authorize?redirect_uri=${redirect}`,
);
const members = vi.fn(async (_query: string) => "已通过｜A（1）");
const reset = vi.fn(async (user: string) => `已清掉 ${user}`);
const get = vi.fn(() => ({ receive, admit, knock, members, reset, status, xLogin }));
const ORIGIN = "https://agent.example";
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
		await deliver(message("42"), ORIGIN);
		expect(get).toHaveBeenCalledWith("me");
		expect(receive).toHaveBeenCalledWith(message("42"));
	});

	it("listed group", async () => {
		await deliver(message("7", "-100", false), ORIGIN);
		await deliver(message("42", "-100", false), ORIGIN);
		expect(get.mock.calls).toEqual([["group"], ["group"]]);
	});

	it("unlisted group", async () => {
		await deliver(message("42", "-200", false), ORIGIN);
		expect(get).not.toHaveBeenCalled();
		await deliver(message("42", "-200", true), ORIGIN);
		expect(get).toHaveBeenCalledWith("me");
	});

	it("strangers knock on the channel's door", async () => {
		await deliver(message("7"), ORIGIN);
		expect(get).toHaveBeenCalledWith("me");
		expect(knock).toHaveBeenCalledWith(message("7"));
		expect(receive).not.toHaveBeenCalled();
		vi.clearAllMocks();
		await deliver(message("7", "-200", true), ORIGIN);
		expect(get).not.toHaveBeenCalled();
	});

	it("join requests", async () => {
		const join = (chatId: string): InboundJoin => ({
			kind: "join",
			channel: "telegram",
			senderId: "7",
			eventId: "1",
			chatId,
			name: "小明",
		});
		await deliver(join("-1003978730875"), ORIGIN);
		expect(get).toHaveBeenCalledWith("me");
		expect(admit).toHaveBeenCalledWith(join("-1003978730875"));
		await deliver(join("-100"), ORIGIN);
		expect(admit).toHaveBeenCalledTimes(1);
	});

	const command = (name: InboundCommand["name"], senderId = "42", args = ""): InboundCommand => ({
		kind: "command",
		channel: "telegram",
		senderId,
		eventId: "1",
		address: { chatId: senderId, replyTo: null },
		name,
		args,
	});

	it("answers commands without waking the companion", async () => {
		await deliver(command("status"), ORIGIN);
		expect(get).toHaveBeenCalledWith("me");
		expect(send).toHaveBeenLastCalledWith({ chatId: "42", replyTo: null }, "模型：m", null);
		await deliver(command("help"), ORIGIN);
		expect(send.mock.lastCall?.[1]).toContain("/status");
		expect(receive).not.toHaveBeenCalled();
	});

	it("answers /x with the X sign-in link, or says X is not set up", async () => {
		await deliver(command("x"), ORIGIN);
		expect(xLogin).toHaveBeenCalledWith("https://agent.example/x/callback");
		await vi.waitFor(() =>
			expect(send.mock.lastCall?.[1]).toContain("https://x.com/i/oauth2/authorize"),
		);
		xLogin.mockRejectedValueOnce(new Error("X is not configured for this principal"));
		await deliver(command("x"), ORIGIN);
		await vi.waitFor(() => expect(send.mock.lastCall?.[1]).toBe("这个账号没有配置 X。"));
	});

	it("answers /members, or says there is no channel", async () => {
		await deliver(command("members", "42", "A"), ORIGIN);
		expect(members).toHaveBeenCalledWith("A");
		await vi.waitFor(() => expect(send.mock.lastCall?.[1]).toBe("已通过｜A（1）"));
		members.mockRejectedValueOnce(new Error("No channel to review joins for"));
		await deliver(command("members"), ORIGIN);
		await vi.waitFor(() => expect(send.mock.lastCall?.[1]).toBe("这个账号没有要审核的频道。"));
	});

	it("answers /reset with the user it names, or says there is no channel", async () => {
		await deliver(command("reset", "42", "77"), ORIGIN);
		expect(reset).toHaveBeenCalledWith("77");
		await vi.waitFor(() => expect(send.mock.lastCall?.[1]).toBe("已清掉 77"));
		reset.mockRejectedValueOnce(new Error("No channel to review joins for"));
		await deliver(command("reset", "42", "77"), ORIGIN);
		await vi.waitFor(() => expect(send.mock.lastCall?.[1]).toBe("这个账号没有要审核的频道。"));
	});

	it("drops commands from a sender not in OWNERS", async () => {
		await deliver(command("status", "7"), ORIGIN);
		expect(get).not.toHaveBeenCalled();
		expect(send).not.toHaveBeenCalled();
	});
});
