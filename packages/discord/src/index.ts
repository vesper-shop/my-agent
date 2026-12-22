import { ofetch, type $Fetch } from "ofetch";
import * as v from "valibot";
import type { Channel, ChannelAddress, InboundMessage, Reaction } from "@my-agent/channels";
import { createGateway, type Gateway, type GatewayStore } from "./gateway";

export { GatewayState, INTENTS, type Gateway, type GatewayStore } from "./gateway";
export { readMessage, readReaction } from "./read";

const EMOJI: Record<Reaction, string> = {
	heart: "❤️",
	like: "👍",
	laugh: "🤣",
	hug: "🤗",
	cry: "😭",
	think: "🤔",
	wow: "🤯",
	shy: "🙈",
	fire: "🔥",
	party: "🎉",
};

const Sent = v.object({ id: v.string() });

export interface DiscordConfig {
	token: string;
	apiBase: string;
}

export interface DiscordAdapter {
	channel: Channel;
	gateway(store: GatewayStore, onMessage: (message: InboundMessage) => Promise<void>): Gateway;
}

const reply = (quote: string | null) =>
	quote === null ? {} : { message_reference: { message_id: quote, fail_if_not_exists: false } };

export function createDiscord(config: DiscordConfig): DiscordAdapter {
	const api: $Fetch = ofetch.create({
		baseURL: config.apiBase,
		headers: {
			authorization: `Bot ${config.token}`,
			"user-agent": "DiscordBot (https://discord.com/developers/docs, 10)",
		},
	});

	async function message(to: ChannelAddress, body: object | FormData) {
		const sent = await api(`/channels/${to.chatId}/messages`, { method: "POST", body });
		return v.parse(Sent, sent).id;
	}

	function file(to: ChannelAddress, blob: Blob, name: string, quote: string | null) {
		const form = new FormData();
		form.append(
			"payload_json",
			JSON.stringify({ ...reply(quote), attachments: [{ id: 0, filename: name }] }),
		);
		form.append("files[0]", blob, name);
		return message(to, form);
	}

	const channel: Channel = {
		send: (to, text, quote) =>
			message(to, { content: text, allowed_mentions: { parse: [] }, ...reply(quote) }),
		async sticker(to, url, quote) {
			return file(to, await ofetch(url, { responseType: "blob" }), "sticker.webp", quote);
		},
		photo: (to, image, quote) => file(to, image, "drawing.jpg", quote),
		async typing(to) {
			await api(`/channels/${to.chatId}/typing`, { method: "POST" });
		},
		async react(chatId, messageId, reaction) {
			const emoji = encodeURIComponent(EMOJI[reaction]);
			await api(`/channels/${chatId}/messages/${messageId}/reactions/${emoji}/@me`, {
				method: "PUT",
			});
		},
		async unsend(chatId, messageId) {
			await api(`/channels/${chatId}/messages/${messageId}`, { method: "DELETE" });
		},
		image: (ref) => ofetch(ref, { responseType: "blob" }),
	};

	const gateway: DiscordAdapter["gateway"] = (store, onMessage) =>
		createGateway({
			token: config.token,
			api,
			store,
			onMessage,
			clock: Date.now,
			random: Math.random,
		});

	return { channel, gateway };
}
