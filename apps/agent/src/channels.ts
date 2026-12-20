import type { Channel, ChannelAdapter, ChannelName } from "@my-agent/channels";
import { createDiscord, type DiscordAdapter } from "@my-agent/discord";
import { createFeishu } from "@my-agent/feishu";
import { createTelegram, type TelegramAdapter, type TelegramChannel } from "@my-agent/telegram";
import { env } from "void/env";

let telegramAdapter: TelegramAdapter | null = null;
let feishuAdapter: ChannelAdapter | null = null;
let discordAdapter: DiscordAdapter | null = null;

export type Hooked = Exclude<ChannelName, "discord">;

function telegramOf() {
	if (!telegramAdapter && env.TELEGRAM_BOT_TOKEN && env.TELEGRAM_WEBHOOK_SECRET)
		telegramAdapter = createTelegram({
			token: env.TELEGRAM_BOT_TOKEN,
			webhookSecret: env.TELEGRAM_WEBHOOK_SECRET,
			apiRoot: env.TELEGRAM_API_ROOT,
			owners: Object.keys(env.OWNERS).flatMap((key) =>
				/^telegram:\d+$/.test(key) ? [key.slice("telegram:".length)] : [],
			),
		});
	return telegramAdapter;
}

function feishuOf() {
	if (!feishuAdapter && env.FEISHU_APP_ID && env.FEISHU_APP_SECRET && env.FEISHU_VERIFICATION_TOKEN)
		feishuAdapter = createFeishu({
			appId: env.FEISHU_APP_ID,
			appSecret: env.FEISHU_APP_SECRET,
			verificationToken: env.FEISHU_VERIFICATION_TOKEN,
			encryptKey: env.FEISHU_ENCRYPT_KEY ? env.FEISHU_ENCRYPT_KEY : null,
			apiBase: env.FEISHU_API_BASE,
		});
	return feishuAdapter;
}

function discordOf() {
	if (!discordAdapter && env.DISCORD_BOT_TOKEN)
		discordAdapter = createDiscord({ token: env.DISCORD_BOT_TOKEN, apiBase: env.DISCORD_API_BASE });
	return discordAdapter;
}

export function discord(): DiscordAdapter {
	const configured = discordOf();
	if (!configured) throw new Error("discord channel is not configured");
	return configured;
}

export const adapter = (name: Hooked): ChannelAdapter | null =>
	name === "telegram" ? telegramOf() : feishuOf();

export function channel(name: ChannelName): Channel {
	const configured = name === "discord" ? discordOf() : adapter(name);
	if (!configured) throw new Error(`${name} channel is not configured`);
	return configured.channel;
}

export function telegram(): TelegramChannel {
	const configured = telegramOf();
	if (!configured) throw new Error("telegram channel is not configured");
	return configured.channel;
}

export const telegramChannel = (name: string) => ({
	name,
	post: (text: string, image: Blob | null) => telegram().publish(name, text, image),
});
