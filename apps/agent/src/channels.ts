import type { Channel, ChannelAdapter, ChannelName } from "@my-agent/channels";
import { createFeishu } from "@my-agent/feishu";
import { createTelegram, type TelegramAdapter, type TelegramChannel } from "@my-agent/telegram";
import { env } from "void/env";

let telegramAdapter: TelegramAdapter | null = null;
let feishuAdapter: ChannelAdapter | null = null;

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

export const adapter = (name: ChannelName): ChannelAdapter | null =>
	name === "telegram" ? telegramOf() : feishuOf();

export function channel(name: ChannelName): Channel {
	const configured = adapter(name);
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
