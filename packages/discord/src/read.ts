import * as v from "valibot";
import type { Attachment, InboundMessage, InboundText } from "@my-agent/channels";

const User = v.object({
	id: v.string(),
	username: v.string(),
	global_name: v.nullish(v.string(), null),
	bot: v.optional(v.boolean(), false),
});

const DEFAULT = 0;
const REPLY = 19;
const VOICE = 1 << 13;
const LOTTIE = 3;
const GIF = 4;

const Message = v.object({
	id: v.string(),
	channel_id: v.string(),
	guild_id: v.nullish(v.string(), null),
	type: v.number(),
	author: User,
	member: v.nullish(v.object({ nick: v.nullish(v.string(), null) }), null),
	webhook_id: v.nullish(v.string(), null),
	content: v.string(),
	timestamp: v.string(),
	flags: v.optional(v.number(), 0),
	mentions: v.array(User),
	attachments: v.array(v.object({ url: v.string(), content_type: v.optional(v.string(), "") })),
	sticker_items: v.optional(v.array(v.object({ id: v.string(), format_type: v.number() })), []),
	poll: v.nullish(v.unknown(), null),
	message_reference: v.nullish(v.object({ message_id: v.nullish(v.string(), null) }), null),
	referenced_message: v.nullish(v.object({ author: v.object({ id: v.string() }) }), null),
});
type Message = v.InferOutput<typeof Message>;

const ReactionAdd = v.object({
	user_id: v.string(),
	channel_id: v.string(),
	message_id: v.string(),
	emoji: v.object({ id: v.nullable(v.string()), name: v.nullable(v.string()) }),
	member: v.nullish(v.object({ user: v.object({ bot: v.optional(v.boolean(), false) }) }), null),
});

const name = (user: v.InferOutput<typeof User>) =>
	user.global_name === null ? user.username : user.global_name;

function words(message: Message): string {
	return message.content
		.replace(/<@!?(\d+)>/g, (raw, id: string) => {
			const found = message.mentions.find((user) => user.id === id);
			return found ? `@${name(found)}` : raw;
		})
		.replace(/<a?:(\w+):\d+>/g, ":$1:")
		.replace(/\|\|([\s\S]+?)\|\|/g, "<spoiler>$1</spoiler>");
}

function attachment(message: Message): Attachment | null {
	const [file] = message.attachments;
	if (file) {
		const type = file.content_type;
		if (type.startsWith("image/")) return { kind: "image", ref: file.url };
		if (type.startsWith("video/")) return { kind: "unreadable", what: "video" };
		if (type.startsWith("audio/"))
			return { kind: "unreadable", what: message.flags & VOICE ? "voice" : "audio" };
		return { kind: "unreadable", what: "file" };
	}
	const [sticker] = message.sticker_items;
	if (sticker)
		return {
			kind: "sticker",
			emoji: null,
			ref:
				sticker.format_type === LOTTIE
					? null
					: sticker.format_type === GIF
						? `https://media.discordapp.net/stickers/${sticker.id}.gif`
						: `https://cdn.discordapp.com/stickers/${sticker.id}.png`,
			key: sticker.id,
		};
	if (message.poll !== null) return { kind: "unreadable", what: "poll" };
	return null;
}

export function readMessage(data: unknown, me: string): InboundText | null {
	const message = v.parse(Message, data);
	if (message.author.bot || message.webhook_id !== null) return null;
	if (message.type !== DEFAULT && message.type !== REPLY) return null;
	const text = words(message);
	const attached = attachment(message);
	if (!text && !attached) return null;
	const direct = message.guild_id === null;
	const parent = message.referenced_message;
	const reference = message.message_reference;
	return {
		kind: "text",
		channel: "discord",
		senderId: message.author.id,
		eventId: message.id,
		messageId: message.id,
		chatId: message.channel_id,
		topic: null,
		thread: null,
		text,
		attachment: attached,
		quoted: message.type === REPLY && reference !== null ? reference.message_id : null,
		origin: null,
		from: direct
			? null
			: message.member !== null && message.member.nick !== null
				? message.member.nick
				: name(message.author),
		addressed:
			direct ||
			message.mentions.some((user) => user.id === me) ||
			(parent !== null && parent.author.id === me),
		direct,
		sentAt: Date.parse(message.timestamp),
	};
}

export function readReaction(data: unknown, me: string, now: number): InboundMessage | null {
	const reaction = v.parse(ReactionAdd, data);
	const { id, name } = reaction.emoji;
	if (reaction.user_id === me || name === null) return null;
	if (reaction.member !== null && reaction.member.user.bot) return null;
	const emoji = id === null ? name : `:${name}:`;
	return {
		kind: "reaction",
		channel: "discord",
		senderId: reaction.user_id,
		eventId: `${reaction.message_id}:${reaction.user_id}:${emoji}`,
		messageId: reaction.message_id,
		chatId: reaction.channel_id,
		emoji,
		sentAt: now,
	};
}
