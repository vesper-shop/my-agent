import {
	createFeishu,
	createTelegram,
	type Channel,
	type ChannelAdapter,
	type ChannelName,
} from "@my-agent/channels";
import { env } from "void/env";

const adapters = new Map<ChannelName, ChannelAdapter>();

function create(name: ChannelName): ChannelAdapter | null {
	if (name === "telegram")
		return env.TELEGRAM_BOT_TOKEN && env.TELEGRAM_WEBHOOK_SECRET
			? createTelegram({
					token: env.TELEGRAM_BOT_TOKEN,
					webhookSecret: env.TELEGRAM_WEBHOOK_SECRET,
					apiRoot: env.TELEGRAM_API_ROOT,
					owners: Object.keys(env.OWNERS).flatMap((key) =>
						/^telegram:\d+$/.test(key) ? [key.slice("telegram:".length)] : [],
					),
				})
			: null;
	return env.FEISHU_APP_ID && env.FEISHU_APP_SECRET && env.FEISHU_VERIFICATION_TOKEN
		? createFeishu({
				appId: env.FEISHU_APP_ID,
				appSecret: env.FEISHU_APP_SECRET,
				verificationToken: env.FEISHU_VERIFICATION_TOKEN,
				encryptKey: env.FEISHU_ENCRYPT_KEY ? env.FEISHU_ENCRYPT_KEY : null,
				apiBase: env.FEISHU_API_BASE,
			})
		: null;
}

export function adapter(name: ChannelName): ChannelAdapter | null {
	const cached = adapters.get(name);
	if (cached) return cached;
	const created = create(name);
	if (created) adapters.set(name, created);
	return created;
}

export function channel(name: ChannelName): Channel {
	const configured = adapter(name);
	if (!configured) throw new Error(`${name} channel is not configured`);
	return configured.channel;
}

export const telegramChannel = (name: string) => ({
	name,
	post: (text: string, image: Blob | null) => channel("telegram").publish(name, text, image),
});
