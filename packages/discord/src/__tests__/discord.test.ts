import {
	afterAll,
	afterEach,
	beforeAll,
	beforeEach,
	describe,
	expect,
	it,
	vi,
} from "vite-plus/test";
import type { InboundMessage } from "@my-agent/channels";
import { serveApi, type Api } from "@my-agent/core/testing";
import { createDiscord, INTENTS, readMessage, readReaction, type GatewayState } from "..";

const ME = "900";
const user = (id: string, extra: object = {}) => ({
	id,
	username: `user${id}`,
	global_name: null,
	...extra,
});

const dm = (extra: object = {}) => ({
	id: "m1",
	channel_id: "dm1",
	type: 0,
	author: user("42", { global_name: "小明" }),
	content: "在吗",
	timestamp: "2026-12-20T12:00:00.000Z",
	mentions: [],
	attachments: [],
	...extra,
});

const guild = (extra: object = {}) => dm({ guild_id: "g1", channel_id: "c1", ...extra });

describe("discord read", () => {
	it("direct text", () => {
		expect(readMessage(dm(), ME)).toEqual({
			kind: "text",
			channel: "discord",
			senderId: "42",
			eventId: "m1",
			messageId: "m1",
			chatId: "dm1",
			topic: null,
			thread: null,
			text: "在吗",
			attachment: null,
			quoted: null,
			origin: null,
			from: null,
			addressed: true,
			direct: true,
			sentAt: Date.parse("2026-12-20T12:00:00.000Z"),
		});
	});

	it("guild chatter is not addressed and names the speaker", () => {
		expect(readMessage(guild(), ME)).toMatchObject({
			chatId: "c1",
			from: "小明",
			addressed: false,
			direct: false,
		});
		expect(readMessage(guild({ member: { nick: "阿明" } }), ME)).toMatchObject({ from: "阿明" });
		expect(readMessage(guild({ author: user("42") }), ME)).toMatchObject({ from: "user42" });
	});

	it("a mention addresses her and reads as a name", () => {
		const said = readMessage(
			guild({ content: "<@900> 你看 <@!7> <@8>", mentions: [user(ME, { bot: true }), user("7")] }),
			ME,
		);
		expect(said).toMatchObject({ text: "@user900 你看 @user7 <@8>", addressed: true });
	});

	it("a reply to her addresses her and quotes", () => {
		const reply = guild({
			type: 19,
			message_reference: { message_id: "m0" },
			referenced_message: { author: { id: ME } },
		});
		expect(readMessage(reply, ME)).toMatchObject({ quoted: "m0", addressed: true });
		const other = { ...reply, referenced_message: { author: { id: "7" } } };
		expect(readMessage(other, ME)).toMatchObject({ quoted: "m0", addressed: false });
	});

	it("drops bots, webhooks, system messages and what it cannot read", () => {
		expect(readMessage(dm({ author: user("1", { bot: true }) }), ME)).toBeNull();
		expect(readMessage(guild({ webhook_id: "w1" }), ME)).toBeNull();
		expect(readMessage(guild({ type: 7 }), ME)).toBeNull();
		expect(readMessage(guild({ content: "" }), ME)).toBeNull();
	});

	it("spoilers and custom emoji", () => {
		expect(readMessage(dm({ content: "||秘密|| <:blob:1> <a:wave:2>" }), ME)).toMatchObject({
			text: "<spoiler>秘密</spoiler> :blob: :wave:",
		});
	});

	it("attachments", () => {
		const file = (content_type: string, extra: object = {}) =>
			readMessage(
				dm({ content: "", attachments: [{ url: "https://cdn/f", content_type }], ...extra }),
				ME,
			);
		expect(file("image/png")).toMatchObject({
			attachment: { kind: "image", ref: "https://cdn/f" },
		});
		expect(file("video/mp4")).toMatchObject({ attachment: { kind: "unreadable", what: "video" } });
		expect(file("audio/ogg", { flags: 1 << 13 })).toMatchObject({
			attachment: { kind: "unreadable", what: "voice" },
		});
		expect(file("audio/mpeg")).toMatchObject({ attachment: { kind: "unreadable", what: "audio" } });
		expect(
			readMessage(dm({ content: "", attachments: [{ url: "https://cdn/f" }] }), ME),
		).toMatchObject({ attachment: { kind: "unreadable", what: "file" } });
		expect(readMessage(dm({ content: "", poll: {} }), ME)).toMatchObject({
			attachment: { kind: "unreadable", what: "poll" },
		});
	});

	it("stickers", () => {
		const sticker = (format_type: number) =>
			readMessage(dm({ content: "", sticker_items: [{ id: "s1", name: "hi", format_type }] }), ME);
		expect(sticker(1)).toMatchObject({
			attachment: {
				kind: "sticker",
				emoji: null,
				ref: "https://cdn.discordapp.com/stickers/s1.png",
				key: "s1",
			},
		});
		expect(sticker(4)).toMatchObject({
			attachment: { ref: "https://media.discordapp.net/stickers/s1.gif" },
		});
		expect(sticker(3)).toMatchObject({ attachment: { ref: null, key: "s1" } });
	});

	it("reactions", () => {
		const reaction = (extra: object = {}) => ({
			user_id: "42",
			channel_id: "c1",
			message_id: "m1",
			emoji: { id: null, name: "❤️" },
			...extra,
		});
		expect(readReaction(reaction(), ME, 5)).toEqual({
			kind: "reaction",
			channel: "discord",
			senderId: "42",
			eventId: "m1:42:❤️",
			messageId: "m1",
			chatId: "c1",
			emoji: "❤️",
			sentAt: 5,
		});
		expect(readReaction(reaction({ emoji: { id: "1", name: "blob" } }), ME, 5)).toMatchObject({
			emoji: ":blob:",
		});
		expect(readReaction(reaction({ user_id: ME }), ME, 5)).toBeNull();
		expect(readReaction(reaction({ member: { user: { bot: true } } }), ME, 5)).toBeNull();
		expect(readReaction(reaction({ emoji: { id: "1", name: null } }), ME, 5)).toBeNull();
	});
});

let api: Api;
let bot: object = { url: "wss://gateway.test" };

beforeAll(async () => {
	api = await serveApi((path) => {
		if (path === "/gateway/bot") return bot;
		if (path.startsWith("/file")) return new Uint8Array([1, 2, 3]);
		return { id: "sent1" };
	});
});

afterAll(() => api.close());

const to = { chatId: "c1", topic: null, post: null };

describe("discord channel", () => {
	beforeEach(() => {
		api.calls.length = 0;
	});

	const discord = () => createDiscord({ token: "t", apiBase: api.url }).channel;

	it("sends text, as a reply when it quotes", async () => {
		expect(await discord().send(to, "你好", null)).toBe("sent1");
		expect(await discord().send(to, "嗯", "m1")).toBe("sent1");
		expect(api.bodies("/channels/c1/messages")).toEqual([
			{ content: "你好", allowed_mentions: { parse: [] } },
			{
				content: "嗯",
				allowed_mentions: { parse: [] },
				message_reference: { message_id: "m1", fail_if_not_exists: false },
			},
		]);
		expect(api.calls.map((call) => call.authorization)).toEqual(["Bot t", "Bot t"]);
	});

	it("uploads photos and stickers as files", async () => {
		expect(await discord().photo(to, new Blob(["jpeg"]), "m1")).toBe("sent1");
		await discord().sticker(to, `${api.url}/file/s.webp`, null);
		const [photo, download, sticker] = api.calls;
		expect(photo).toMatchObject({ method: "POST", path: "/channels/c1/messages" });
		expect(photo?.body).toContain('name="files[0]"; filename="drawing.jpg"');
		expect(photo?.body).toContain('"message_reference":{"message_id":"m1"');
		expect(download).toMatchObject({ method: "GET", path: "/file/s.webp" });
		expect(sticker?.body).toContain('filename="sticker.webp"');
	});

	it("types, reacts, unsends and downloads images", async () => {
		await discord().typing(to);
		await discord().react("c1", "m1", "heart");
		await discord().unsend("c1", "m1");
		const image = await discord().image(`${api.url}/file/i.png`);
		expect(api.calls.map((call) => [call.method, call.path])).toEqual([
			["POST", "/channels/c1/typing"],
			["PUT", `/channels/c1/messages/m1/reactions/${encodeURIComponent("❤️")}/@me`],
			["DELETE", "/channels/c1/messages/m1"],
			["GET", "/file/i.png"],
		]);
		expect(new Uint8Array(await image.arrayBuffer())).toEqual(new Uint8Array([1, 2, 3]));
	});
});

class FakeSocket {
	static all: FakeSocket[] = [];
	sent: { op: number; d: unknown }[] = [];
	closed: number | null = null;
	private readonly listeners = new Map<string, ((event: object) => void)[]>();

	constructor(readonly url: string) {
		FakeSocket.all.push(this);
	}

	addEventListener(type: string, listener: (event: object) => void) {
		this.listeners.set(type, [...(this.listeners.get(type) ?? []), listener]);
	}

	send(data: string) {
		this.sent.push(JSON.parse(data));
	}

	close(code: number) {
		this.closed = code;
	}

	emit(payload: object) {
		for (const listener of this.listeners.get("message") ?? [])
			listener({ data: JSON.stringify(payload) });
	}

	end(code: number) {
		for (const listener of this.listeners.get("close") ?? []) listener({ code, reason: "" });
	}

	ops() {
		return this.sent.map((payload) => payload.op);
	}
}

const flush = () => new Promise((resolve) => setImmediate(resolve));
async function opened(count: number) {
	for (let i = 0; i < 100 && FakeSocket.all.length < count; i++) await flush();
	expect(FakeSocket.all).toHaveLength(count);
}
const latest = () => {
	const socket = FakeSocket.all.at(-1);
	if (!socket) throw new Error("no socket");
	return socket;
};

describe("discord gateway", () => {
	let state: GatewayState;
	let heard: InboundMessage[];

	beforeEach(() => {
		vi.useFakeTimers({
			toFake: ["setTimeout", "setInterval", "clearTimeout", "clearInterval", "Date"],
		});
		vi.stubGlobal("WebSocket", FakeSocket);
		vi.spyOn(Math, "random").mockReturnValue(0.5);
		FakeSocket.all = [];
		state = { session: null, held: null };
		heard = [];
		api.calls.length = 0;
	});

	afterEach(() => {
		bot = { url: "wss://gateway.test" };
		vi.useRealTimers();
		vi.unstubAllGlobals();
		vi.restoreAllMocks();
	});

	const gateway = () =>
		createDiscord({ token: "t", apiBase: api.url }).gateway(
			{
				load: () => state,
				save: (next) => {
					state = next;
				},
			},
			async (message) => {
				heard.push(message);
			},
		);

	async function connect() {
		const kept = gateway();
		await kept.keep();
		const socket = latest();
		socket.emit({ op: 10, d: { heartbeat_interval: 1000 } });
		socket.emit({
			op: 0,
			s: 1,
			t: "READY",
			d: { session_id: "s1", resume_gateway_url: "wss://resume.test", user: { id: ME } },
		});
		await flush();
		return { kept, socket };
	}

	it("identifies, heartbeats and hears messages", async () => {
		const { kept, socket } = await connect();
		expect(socket.url).toBe("wss://gateway.test/?v=10&encoding=json");
		expect(socket.sent[0]).toEqual({
			op: 2,
			d: {
				token: "t",
				intents: INTENTS,
				properties: { os: "linux", browser: "my-agent", device: "my-agent" },
			},
		});
		expect(state.session).toEqual({ id: "s1", url: "wss://resume.test", seq: 1, me: ME });
		vi.advanceTimersByTime(500);
		expect(socket.sent.at(-1)).toEqual({ op: 1, d: 1 });
		socket.emit({ op: 11 });
		socket.emit({ op: 1 });
		expect(socket.ops()).toEqual([2, 1, 1]);
		socket.emit({ op: 0, s: 2, t: "MESSAGE_CREATE", d: dm() });
		socket.emit({
			op: 0,
			s: 3,
			t: "MESSAGE_REACTION_ADD",
			d: { user_id: "42", channel_id: "dm1", message_id: "m1", emoji: { id: null, name: "👍" } },
		});
		socket.emit({ op: 0, s: 4, t: "TYPING_START", d: {} });
		await flush();
		expect(heard.map((message) => message.kind)).toEqual(["text", "reaction"]);
		expect(state.session?.seq).toBe(4);
		await kept.keep();
		expect(FakeSocket.all).toHaveLength(1);
		expect(api.calls.filter((call) => call.path === "/gateway/bot")).toHaveLength(1);
	});

	it("resumes after a missed heartbeat ack", async () => {
		const { socket } = await connect();
		vi.advanceTimersByTime(500);
		vi.advanceTimersByTime(1000);
		expect(socket.closed).toBe(4000);
		await flush();
		const next = latest();
		expect(next.url).toBe("wss://resume.test/?v=10&encoding=json");
		next.emit({ op: 10, d: { heartbeat_interval: 1000 } });
		expect(next.sent[0]).toEqual({ op: 6, d: { token: "t", session_id: "s1", seq: 1 } });
		socket.end(4000);
		socket.emit({ op: 0, s: 9, t: "MESSAGE_CREATE", d: dm() });
		await flush();
		expect(FakeSocket.all).toHaveLength(2);
		expect(heard).toEqual([]);
	});

	it("reconnects when asked and after a stale session starts over", async () => {
		const { socket } = await connect();
		socket.emit({ op: 7 });
		expect(socket.closed).toBe(4000);
		socket.end(4000);
		await flush();
		const resumed = latest();
		expect(resumed.url).toBe("wss://resume.test/?v=10&encoding=json");
		resumed.emit({ op: 10, d: { heartbeat_interval: 1000 } });
		resumed.emit({ op: 0, s: 2, t: "RESUMED", d: null });
		await flush();
		resumed.end(4009);
		expect(state.session).toBeNull();
		await opened(3);
		expect(latest().url).toBe("wss://gateway.test/?v=10&encoding=json");
	});

	it("an invalid session waits for the next keep to identify again", async () => {
		const { kept, socket } = await connect();
		socket.emit({ op: 9, d: false });
		expect(socket.closed).toBe(4000);
		expect(state.session).toBeNull();
		socket.end(4000);
		await flush();
		expect(FakeSocket.all).toHaveLength(1);
		await kept.keep();
		expect(latest().url).toBe("wss://gateway.test/?v=10&encoding=json");
		latest().emit({ op: 10, d: { heartbeat_interval: 1000 } });
		expect(latest().ops()).toEqual([2]);
	});

	it("opens one socket for keeps that overlap", async () => {
		const kept = gateway();
		await Promise.all([kept.keep(), kept.keep()]);
		expect(FakeSocket.all).toHaveLength(1);
	});

	it("logs what it cannot handle", async () => {
		const error = vi.spyOn(console, "error").mockImplementation(() => {});
		const kept = gateway();
		await kept.keep();
		latest().emit({ op: 0, s: 1, t: "MESSAGE_CREATE", d: dm() });
		await flush();
		expect(error).toHaveBeenLastCalledWith(
			"Discord gateway event failed",
			new Error("Discord sent MESSAGE_CREATE before READY"),
		);
		const { socket } = await connect();
		bot = {};
		socket.end(4009);
		for (let i = 0; i < 100 && error.mock.calls.length < 2; i++) await flush();
		expect(error.mock.lastCall?.[0]).toBe("Discord gateway reconnect failed");
		expect(heard).toEqual([]);
	});

	it("holds off for an hour when Discord refuses the bot", async () => {
		const { kept, socket } = await connect();
		socket.end(4014);
		await flush();
		expect(state).toEqual({ session: null, held: Date.now() + 3_600_000 });
		await kept.keep();
		expect(FakeSocket.all).toHaveLength(1);
		vi.advanceTimersByTime(3_600_001);
		await kept.keep();
		expect(FakeSocket.all).toHaveLength(2);
	});
});
