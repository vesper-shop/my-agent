import { beforeEach, describe, expect, it, vi } from "vite-plus/test";
import type {
	InboundCommand,
	InboundJoin,
	InboundMember,
	InboundReaction,
	InboundText,
} from "@my-agent/channels";

const receive = vi.fn();
const admit = vi.fn();
const knock = vi.fn();
const status = vi.fn(async () => "模型：m");
const xLogin = vi.fn(
	async (redirect: string) => `https://x.com/i/oauth2/authorize?redirect_uri=${redirect}`,
);
const members = vi.fn(async (_query: string) => "已通过｜A（1）");
const decline = vi.fn(async (user: string) => `已拒绝 ${user}`);
const approve = vi.fn(async (user: string) => `已通过 ${user}`);
const remove = vi.fn(async (user: string) => `已移出 ${user}`);
const get = vi.fn(() => ({
	receive,
	admit,
	knock,
	members,
	approve,
	decline,
	remove,
	status,
	xLogin,
}));
const ORIGIN = "https://agent.example";
const send = vi.fn();

vi.mock("cloudflare:workers", () => ({ waitUntil: (work: Promise<void>) => work }));
vi.mock("void/env", () => ({
	env: {
		OWNERS: {
			"telegram:42": "me",
			"telegram:-100": "group",
			"discord:500": "me",
			"discord:600": "group",
		},
	},
}));
vi.mock("#durable/companion", () => ({ Companion: { get } }));
vi.mock("#channels", () => ({ channel: () => ({ send }) }));

const { deliver, receive: hear } = await import("#ingress");

const message = (senderId: string, chatId = senderId, addressed = true): InboundText => ({
	kind: "text",
	channel: "telegram",
	senderId,
	eventId: "1",
	messageId: "1",
	chatId,
	topic: null,
	thread: null,
	text: "hi",
	attachment: null,
	quoted: null,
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

	it("member changes in her channel", async () => {
		const left = (chatId: string): InboundMember => ({
			kind: "member",
			channel: "telegram",
			senderId: "7",
			eventId: "2",
			chatId,
			inside: false,
		});
		await deliver(left("-1003978730875"), ORIGIN);
		expect(admit).toHaveBeenCalledWith(left("-1003978730875"));
		await deliver(left("-100"), ORIGIN);
		expect(admit).toHaveBeenCalledTimes(1);
	});

	it("Discord messages from the gateway", async () => {
		const said = (senderId: string, chatId: string, addressed: boolean): InboundText => ({
			...message(senderId, chatId, addressed),
			channel: "discord",
			direct: false,
			from: "小明",
		});
		await hear(said("500", "dm1", true));
		expect(receive).toHaveBeenLastCalledWith({ ...said("500", "dm1", true), from: null });
		await hear(said("7", "600", false));
		await hear(said("500", "700", false));
		await hear({ ...said("7", "dm2", true), direct: true });
		expect(get.mock.calls).toEqual([["me"], ["group"]]);
		expect(knock).not.toHaveBeenCalled();
	});

	const command = (name: InboundCommand["name"], senderId = "42", args = ""): InboundCommand => ({
		kind: "command",
		channel: "telegram",
		senderId,
		eventId: "1",
		chatId: senderId,
		topic: null,
		quote: null,
		name,
		args,
	});

	it("answers commands without waking the companion", async () => {
		await deliver(command("status"), ORIGIN);
		expect(get).toHaveBeenCalledWith("me");
		expect(send).toHaveBeenLastCalledWith(
			{ chatId: "42", topic: null, post: null },
			"模型：m",
			null,
		);
		await deliver(command("help"), ORIGIN);
		expect(send.mock.lastCall?.[1]).toContain("/status");
		expect(receive).not.toHaveBeenCalled();
	});

	it("answers /x with the X sign-in link", async () => {
		await deliver(command("x"), ORIGIN);
		expect(xLogin).toHaveBeenCalledWith("https://agent.example/x/callback");
		await vi.waitFor(() =>
			expect(send.mock.lastCall?.[1]).toContain("https://x.com/i/oauth2/authorize"),
		);
	});

	it("answers /members", async () => {
		await deliver(command("members", "42", "A"), ORIGIN);
		expect(members).toHaveBeenCalledWith("A");
		await vi.waitFor(() => expect(send.mock.lastCall?.[1]).toBe("已通过｜A（1）"));
	});

	it("answers /approve, /decline and /remove with the user each names", async () => {
		await deliver(command("approve", "42", "76"), ORIGIN);
		await vi.waitFor(() => expect(send.mock.lastCall?.[1]).toBe("已通过 76"));
		await deliver(command("decline", "42", "77"), ORIGIN);
		await vi.waitFor(() => expect(send.mock.lastCall?.[1]).toBe("已拒绝 77"));
		await deliver(command("remove", "42", "78"), ORIGIN);
		await vi.waitFor(() => expect(send.mock.lastCall?.[1]).toBe("已移出 78"));
		expect([approve, decline, remove].map((answer) => answer.mock.lastCall)).toEqual([
			["76"],
			["77"],
			["78"],
		]);
	});

	it("reactions go to whoever reacted", async () => {
		const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
		const reaction = (senderId: string): InboundReaction => ({
			kind: "reaction",
			channel: "telegram",
			senderId,
			eventId: "1",
			messageId: "5",
			chatId: "-100",
			emoji: "❤",
			sentAt: 0,
		});
		await hear(reaction("42"));
		expect(receive).toHaveBeenCalledWith(reaction("42"));
		await hear(reaction("7"));
		expect(get).toHaveBeenCalledTimes(1);
		expect(warn).toHaveBeenCalledWith("Ignored message from a sender not in OWNERS", "telegram:7");
	});

	it("drops commands from a sender not in OWNERS", async () => {
		await deliver(command("status", "7"), ORIGIN);
		expect(get).not.toHaveBeenCalled();
		expect(send).not.toHaveBeenCalled();
	});
});
