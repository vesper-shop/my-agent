import { ofetch } from "ofetch";
import { Api, Bot, GrammyError, InputFile, webhookCallback } from "grammy";
import type {
	BotFullInfo,
	ChatMember,
	Message,
	MessageEntity,
	ReactionTypeEmoji,
} from "grammy/types";
import {
	COMMANDS,
	type Attachment,
	type Channel,
	type ChannelAdapter,
	type ChannelAddress,
	type Command,
	type InboundText,
	type OnMessage,
	type Published,
	type Reaction,
	type Unreadable,
} from "@my-agent/channels";

export interface TelegramChannel extends Channel {
	publish(chatId: string, text: string, image: Blob | null): Promise<Published>;
	approve(chatId: string, userId: string): Promise<boolean>;
	decline(chatId: string, userId: string): Promise<void>;
	remove(chatId: string, userId: string): Promise<void>;
}

export interface TelegramAdapter extends ChannelAdapter {
	channel: TelegramChannel;
}

const EMOJI: Record<Reaction, ReactionTypeEmoji["emoji"]> = {
	heart: "❤",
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

const UNREADABLE: [keyof Message, Unreadable][] = [
	["voice", "voice"],
	["audio", "audio"],
	["video", "video"],
	["video_note", "video"],
	["animation", "animation"],
	["document", "file"],
	["poll", "poll"],
	["location", "location"],
	["contact", "contact"],
];

const FRAMED: ["animation" | "video" | "video_note", "animation" | "video"][] = [
	["animation", "animation"],
	["video", "video"],
	["video_note", "video"],
];

const REFUSED = [400, 403, 429];

const GONE = "HIDE_REQUESTER_MISSING";

const INSIDE = "USER_ALREADY_PARTICIPANT";

const answered = (error: Error, what: string) =>
	error instanceof GrammyError && error.description.includes(what);

const inside = (member: ChatMember) =>
	member.status === "creator" ||
	member.status === "administrator" ||
	member.status === "member" ||
	(member.status === "restricted" && member.is_member);

const picture = async (image: Blob) =>
	new InputFile(new Uint8Array(await image.arrayBuffer()), "drawing.jpg");

const folded = (text: string, entities: MessageEntity[]) =>
	entities
		.filter((e) => e.type === "spoiler")
		.sort((a, b) => b.offset - a.offset)
		.reduce(
			(t, e) =>
				`${t.slice(0, e.offset)}<spoiler>${t.slice(e.offset, e.offset + e.length)}</spoiler>${t.slice(e.offset + e.length)}`,
			text,
		);

const isCommand = (name: string): name is Command => Object.hasOwn(COMMANDS, name);

function spot(message: Message): { topic: string | null; thread: string | null } {
	if (message.is_automatic_forward) return { topic: null, thread: String(message.message_id) };
	if (!message.message_thread_id) return { topic: null, thread: null };
	const id = String(message.message_thread_id);
	return message.is_topic_message ? { topic: id, thread: null } : { topic: null, thread: id };
}

export interface TelegramConfig {
	token: string;
	webhookSecret: string;
	apiRoot: string;
	owners: string[];
}

export function createTelegram(config: TelegramConfig): TelegramAdapter {
	const client = { apiRoot: config.apiRoot };
	const api = new Api(config.token, client);

	const place = (to: ChannelAddress, quote: string | null) => {
		const answered = to.post === null ? quote : to.post;
		return {
			...(to.topic === null ? {} : { message_thread_id: Number(to.topic) }),
			...(answered === null
				? {}
				: {
						reply_parameters: {
							message_id: Number(answered),
							allow_sending_without_reply: to.post === null,
						},
					}),
		};
	};

	const channel: TelegramChannel = {
		async send(to, text, quote) {
			const sent = await api.sendMessage(to.chatId, text, place(to, quote));
			return String(sent.message_id);
		},
		async publish(chatId, text, image) {
			const sending =
				image === null
					? api.sendMessage(chatId, text)
					: api.sendPhoto(chatId, await picture(image), { caption: text });
			return sending.then(
				(sent) => ({ id: String(sent.message_id), refused: null }),
				(error: Error) => {
					if (error instanceof GrammyError && REFUSED.includes(error.error_code))
						return { id: null, refused: error.description };
					throw error;
				},
			);
		},
		async sticker(to, url, quote) {
			const sent = await api.sendSticker(to.chatId, url, place(to, quote));
			return String(sent.message_id);
		},
		async photo(to, image, quote) {
			const sent = await api.sendPhoto(to.chatId, await picture(image), place(to, quote));
			return String(sent.message_id);
		},
		async typing(to) {
			if (to.post !== null) return;
			await api.sendChatAction(to.chatId, "typing", place(to, null));
		},
		async react(chatId, messageId, reaction) {
			await api.setMessageReaction(chatId, Number(messageId), [
				{ type: "emoji", emoji: EMOJI[reaction] },
			]);
		},
		async unsend(chatId, messageId) {
			await api.deleteMessage(chatId, Number(messageId));
		},
		async image(ref) {
			const file = await api.getFile(ref);
			if (!file.file_path) throw new Error(`Telegram file ${ref} has no path`);
			const bytes = await ofetch(`${config.apiRoot}/file/bot${config.token}/${file.file_path}`, {
				responseType: "arrayBuffer",
			});
			return new Blob([bytes], { type: "image/jpeg" });
		},
		async approve(chatId, userId) {
			return api.approveChatJoinRequest(chatId, Number(userId)).then(
				() => true,
				(error: Error) => {
					if (answered(error, INSIDE)) return true;
					if (answered(error, GONE)) return false;
					throw error;
				},
			);
		},
		async decline(chatId, userId) {
			await api.declineChatJoinRequest(chatId, Number(userId)).catch((error: Error) => {
				if (!answered(error, GONE)) throw error;
			});
		},
		async remove(chatId, userId) {
			await api.unbanChatMember(chatId, Number(userId));
		},
	};

	function attachment(message: Message): Attachment | null {
		if (message.photo) {
			const largest = message.photo.at(-1);
			if (largest) return { kind: "image", ref: largest.file_id };
		}
		if (message.sticker) {
			const { emoji, thumbnail, file_id, file_unique_id, is_animated, is_video } = message.sticker;
			return {
				kind: "sticker",
				emoji: emoji ? emoji : null,
				ref: !is_animated && !is_video ? file_id : thumbnail ? thumbnail.file_id : null,
				key: file_unique_id,
			};
		}
		for (const [key, what] of FRAMED) {
			const media = message[key];
			if (media && media.thumbnail) return { kind: "frame", ref: media.thumbnail.file_id, what };
		}
		const found = UNREADABLE.find(([key]) => key in message);
		return found ? { kind: "unreadable", what: found[1] } : null;
	}

	function inbound(
		updateId: number,
		message: Message,
		fields: Pick<InboundText, "kind" | "senderId" | "from" | "addressed" | "direct">,
	): InboundText | null {
		const text = message.text
			? folded(message.text, message.entities ? message.entities : [])
			: message.caption
				? folded(message.caption, message.caption_entities ? message.caption_entities : [])
				: "";
		const attached = attachment(message);
		if (!text && !attached) return null;
		const parent = message.reply_to_message;
		return {
			...fields,
			channel: "telegram",
			eventId: String(updateId),
			messageId: String(message.message_id),
			chatId: String(message.chat.id),
			...spot(message),
			text,
			attachment: attached,
			quoted:
				parent && parent.is_automatic_forward !== true && !("forum_topic_created" in parent)
					? String(parent.message_id)
					: null,
			origin:
				message.is_automatic_forward === true && message.forward_origin
					? message.forward_origin.type === "channel"
						? String(message.forward_origin.message_id)
						: null
					: null,
			sentAt: message.date * 1000,
		};
	}

	function command(
		message: Message,
		handle: string | null,
	): { name: Command; args: string } | null {
		if (message.sender_chat || !message.from || !message.text || !message.entities) return null;
		if (!config.owners.includes(String(message.from.id))) return null;
		const [entity] = message.entities;
		if (!entity || entity.type !== "bot_command" || entity.offset !== 0) return null;
		const token = message.text.slice(1, entity.length).toLowerCase();
		const at = token.indexOf("@");
		if (at !== -1 && token.slice(at) !== handle) return null;
		const name = at === -1 ? token : token.slice(0, at);
		return isCommand(name) ? { name, args: message.text.slice(entity.length).trim() } : null;
	}

	function listen(botInfo: BotFullInfo, onMessage: OnMessage) {
		const bot = new Bot(config.token, { client, botInfo });
		const handle = botInfo.username ? `@${botInfo.username.toLowerCase()}` : null;
		bot.on("message", (ctx, next) => {
			const typed = command(ctx.message, handle);
			if (!typed) return next();
			const direct = ctx.chat.type === "private";
			return onMessage({
				kind: "command",
				channel: "telegram",
				senderId: String(ctx.from.id),
				chatId: String(ctx.chat.id),
				topic: spot(ctx.message).topic,
				quote: direct ? null : String(ctx.message.message_id),
				...typed,
			});
		});
		bot.chatType("private").on("message", (ctx) => {
			const said = inbound(ctx.update.update_id, ctx.message, {
				kind: "text",
				senderId: String(ctx.from.id),
				from: null,
				addressed: true,
				direct: true,
			});
			if (said) return onMessage(said);
		});
		bot.chatType(["group", "supergroup"]).on("message", (ctx) => {
			const message = ctx.message;
			const post = message.is_automatic_forward === true && "sender_chat" in message;
			if (!post && !message.sender_chat && ctx.from.is_bot) return;
			const parent = message.reply_to_message;
			const addressed =
				post ||
				message.is_topic_message === true ||
				(!!parent &&
					(parent.is_automatic_forward === true ||
						(!!parent.from && parent.from.id === botInfo.id))) ||
				ctx
					.entities(["mention", "text_mention"])
					.some((e) =>
						e.type === "text_mention" ? e.user.id === botInfo.id : e.text.toLowerCase() === handle,
					);
			const chat = message.sender_chat;
			const said = inbound(ctx.update.update_id, message, {
				kind: post ? "post" : "text",
				senderId: String(chat ? chat.id : ctx.from.id),
				from: post ? null : chat && chat.title ? chat.title : ctx.from.first_name,
				addressed,
				direct: false,
			});
			if (said) return onMessage(said);
		});
		bot.on("chat_join_request", (ctx) => {
			const { chat, from } = ctx.chatJoinRequest;
			return onMessage({
				kind: "join",
				channel: "telegram",
				senderId: String(from.id),
				eventId: String(ctx.update.update_id),
				chatId: String(chat.id),
				name: [from.first_name, from.last_name].filter(Boolean).join(" "),
			});
		});
		bot.on("chat_member", (ctx) => {
			const { chat, old_chat_member, new_chat_member } = ctx.chatMember;
			const now = inside(new_chat_member);
			if (now === inside(old_chat_member)) return;
			return onMessage({
				kind: "member",
				channel: "telegram",
				senderId: String(new_chat_member.user.id),
				eventId: String(ctx.update.update_id),
				chatId: String(chat.id),
				inside: now,
			});
		});
		bot.on("message_reaction", (ctx) => {
			const { user, chat, message_id, date } = ctx.messageReaction;
			const { emojiAdded } = ctx.reactions();
			if (!user || !emojiAdded.length) return;
			return onMessage({
				kind: "reaction",
				channel: "telegram",
				senderId: String(user.id),
				eventId: String(ctx.update.update_id),
				messageId: String(message_id),
				chatId: String(chat.id),
				emoji: emojiAdded.join(""),
				sentAt: date * 1000,
			});
		});
		return webhookCallback(bot, "std/http", { secretToken: config.webhookSecret });
	}

	const menu = Object.entries(COMMANDS).map(([command, description]) => ({ command, description }));
	const register = () =>
		Promise.all(
			config.owners.map((owner) =>
				api.setMyCommands(menu, { scope: { type: "chat", chat_id: Number(owner) } }),
			),
		).catch((error: unknown) => console.warn("Telegram command menu not registered", error));

	function webhook(onMessage: OnMessage) {
		let handle: ((request: Request) => Promise<Response>) | null = null;
		return async (request: Request) => {
			if (!handle) {
				const [me] = await Promise.all([api.getMe(), register()]);
				handle = listen(me, onMessage);
			}
			return handle(request);
		};
	}

	return { channel, webhook };
}
