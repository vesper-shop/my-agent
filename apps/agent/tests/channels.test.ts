import type { Channel } from "@my-agent/channels";
import type { DiscordAdapter, DiscordConfig } from "@my-agent/discord";
import type { FeishuConfig } from "@my-agent/feishu";
import type { TelegramAdapter, TelegramConfig } from "@my-agent/telegram";
import { beforeEach, describe, expect, it, vi } from "vite-plus/test";

const state = vi.hoisted(() => {
	const telegram: TelegramConfig[] = [];
	const feishu: FeishuConfig[] = [];
	const discord: DiscordConfig[] = [];
	const published: { chatId: string; text: string; image: Blob | null }[] = [];
	return {
		env: {
			OWNERS: { "telegram:42": "me", "telegram:-100": "group", "feishu:ou_1": "me" },
			TELEGRAM_BOT_TOKEN: "bot",
			TELEGRAM_WEBHOOK_SECRET: "secret",
			TELEGRAM_API_ROOT: "https://telegram.test",
			FEISHU_APP_ID: "app",
			FEISHU_APP_SECRET: "app-secret",
			FEISHU_VERIFICATION_TOKEN: "verify",
			FEISHU_ENCRYPT_KEY: "",
			FEISHU_API_BASE: "https://feishu.test",
			DISCORD_BOT_TOKEN: "discord-bot",
			DISCORD_API_BASE: "https://discord.test",
		},
		telegram,
		feishu,
		discord,
		published,
		webhooks: 0,
	};
});

const fake: Channel = {
	send: async () => "1",
	sticker: async () => {},
	photo: async () => "1",
	typing: async () => {},
	react: async () => {},
	unsend: async () => {},
	image: async () => new Blob(),
};

function fakeAdapter(): TelegramAdapter {
	return {
		channel: {
			...fake,
			publish: async (chatId, text, image) => {
				state.published.push({ chatId, text, image });
				return { id: "p1", refused: null };
			},
			approve: async () => true,
			decline: async () => {},
			remove: async () => {},
		},
		webhook: (onMessage) => {
			state.webhooks += 1;
			return async (request) => {
				await onMessage({
					kind: "command",
					channel: "telegram",
					senderId: "42",
					eventId: "1",
					name: "help",
					args: "",
					chatId: "42",
					topic: null,
					quote: null,
				});
				return new Response(await request.text());
			};
		},
	};
}

const discordAdapter: DiscordAdapter = {
	channel: fake,
	gateway: () => ({ keep: async () => {} }),
};

vi.mock("void/env", () => ({ env: state.env }));
vi.mock("@my-agent/discord", () => ({
	createDiscord: (config: DiscordConfig) => {
		state.discord.push(config);
		return discordAdapter;
	},
}));
vi.mock("#ingress", () => ({ deliver: async () => {} }));
vi.mock("@my-agent/telegram", () => ({
	createTelegram: (config: TelegramConfig) => {
		state.telegram.push(config);
		return fakeAdapter();
	},
}));
vi.mock("@my-agent/feishu", () => ({
	createFeishu: (config: FeishuConfig) => {
		state.feishu.push(config);
		return fakeAdapter();
	},
}));

const post = (body: string) => new Request("https://agent.test/webhooks", { method: "POST", body });

beforeEach(() => {
	vi.resetModules();
	state.telegram.length = 0;
	state.feishu.length = 0;
	state.discord.length = 0;
	state.published.length = 0;
	state.webhooks = 0;
});

describe("channels", () => {
	it("builds each configured adapter once from env", async () => {
		const { adapter, channel, telegramChannel } = await import("#channels");
		expect(adapter("telegram")).toBe(adapter("telegram"));
		expect(state.telegram).toEqual([
			{
				token: "bot",
				webhookSecret: "secret",
				apiRoot: "https://telegram.test",
				owners: ["42"],
			},
		]);
		channel("feishu");
		expect(state.feishu).toEqual([
			{
				appId: "app",
				appSecret: "app-secret",
				verificationToken: "verify",
				encryptKey: null,
				apiBase: "https://feishu.test",
			},
		]);
		const { discord } = await import("#channels");
		expect(discord()).toBe(discordAdapter);
		expect(channel("discord")).toBe(fake);
		expect(state.discord).toEqual([{ token: "discord-bot", apiBase: "https://discord.test" }]);
		const image = new Blob(["png"]);
		await telegramChannel("@diary").post("hello", image);
		expect(state.published).toEqual([{ chatId: "@diary", text: "hello", image }]);
	});

	it("reports channels without credentials as unconfigured", async () => {
		state.env.TELEGRAM_BOT_TOKEN = "";
		state.env.FEISHU_ENCRYPT_KEY = "key";
		state.env.FEISHU_APP_ID = "";
		const { adapter, channel, telegram } = await import("#channels");
		expect(adapter("telegram")).toBeNull();
		expect(() => telegram()).toThrow("telegram channel is not configured");
		expect(() => channel("feishu")).toThrow("feishu channel is not configured");
		state.env.FEISHU_APP_ID = "app";
		expect(adapter("feishu")).not.toBeNull();
		expect(state.feishu).toEqual([expect.objectContaining({ encryptKey: "key" })]);
		state.env.TELEGRAM_BOT_TOKEN = "bot";
		state.env.FEISHU_ENCRYPT_KEY = "";
		state.env.DISCORD_BOT_TOKEN = "";
		const { discord } = await import("#channels");
		expect(() => discord()).toThrow("discord channel is not configured");
		expect(() => channel("discord")).toThrow("discord channel is not configured");
		state.env.DISCORD_BOT_TOKEN = "discord-bot";
	});
});

describe("webhook", () => {
	it("hands requests to one channel webhook and 404s unconfigured ones", async () => {
		const { webhook } = await import("#webhook");
		const telegram = webhook("telegram");
		expect(await (await telegram(post("one"))).text()).toBe("one");
		expect(await (await telegram(post("two"))).text()).toBe("two");
		expect(state.webhooks).toBe(1);
		state.env.FEISHU_APP_ID = "";
		const missing = await webhook("feishu")(post("x"));
		expect(missing.status).toBe(404);
		state.env.FEISHU_APP_ID = "app";
	});
});
