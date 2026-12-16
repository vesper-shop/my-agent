import { ofetch, type $Fetch } from "ofetch";
import * as v from "valibot";
import type {
	Attachment,
	Channel,
	ChannelAdapter,
	ChannelAddress,
	InboundMessage,
	OnMessage,
	Reaction,
	Unreadable,
} from "./types";

const json = <S extends v.GenericSchema>(schema: S) => v.pipe(v.string(), v.parseJson(), schema);

const Encrypted = json(v.object({ encrypt: v.string() }));

const UrlVerification = v.object({
	type: v.literal("url_verification"),
	challenge: v.string(),
	token: v.string(),
});

const Header = v.object({
	event_id: v.string(),
	event_type: v.string(),
	token: v.string(),
	create_time: v.string(),
});

const Callback = v.object({ schema: v.literal("2.0"), header: Header });

const MessageReceived = v.object({
	header: Header,
	event: v.object({
		sender: v.object({ sender_id: v.object({ open_id: v.string() }) }),
		message: v.object({
			message_id: v.string(),
			parent_id: v.optional(v.string()),
			chat_id: v.string(),
			chat_type: v.string(),
			message_type: v.string(),
			content: v.string(),
		}),
	}),
});

const ReactionCreated = v.object({
	header: Header,
	event: v.object({
		message_id: v.string(),
		reaction_type: v.object({ emoji_type: v.string() }),
		operator_type: v.string(),
		user_id: v.object({ open_id: v.string() }),
		action_time: v.string(),
	}),
});

const TextContent = json(v.object({ text: v.string() }));
const ImageContent = json(v.object({ image_key: v.string() }));
const PostContent = json(
	v.object({
		title: v.string(),
		content: v.array(
			v.array(
				v.union([
					v.object({ tag: v.picklist(["text", "a"]), text: v.string() }),
					v.object({ tag: v.literal("at"), user_name: v.string() }),
					v.object({ tag: v.literal("img"), image_key: v.string() }),
					v.object({ tag: v.string() }),
				]),
			),
		),
	}),
);

const UNREADABLE: Record<string, Unreadable> = {
	audio: "voice",
	media: "video",
	file: "file",
	location: "location",
	share_user: "contact",
};

const Result = v.object({ code: v.number(), msg: v.string() });
const Sent = v.object({ data: v.object({ message_id: v.string() }) });

const TenantToken = v.object({ tenant_access_token: v.string(), expire: v.number() });

export type FeishuCallback =
	| { kind: "challenge"; challenge: string }
	| { kind: "message"; message: InboundMessage }
	| { kind: "ignored" };

const encoder = new TextEncoder();

async function sha256(text: string): Promise<ArrayBuffer> {
	return crypto.subtle.digest("SHA-256", encoder.encode(text));
}

export async function feishuSignature(
	timestamp: string,
	nonce: string,
	encryptKey: string,
	body: string,
): Promise<string> {
	const digest = await sha256(timestamp + nonce + encryptKey + body);
	return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, "0")).join("");
}

export async function decryptFeishu(encrypted: string, encryptKey: string): Promise<string> {
	const raw = Uint8Array.from(atob(encrypted), (c) => c.charCodeAt(0));
	const key = await crypto.subtle.importKey("raw", await sha256(encryptKey), "AES-CBC", false, [
		"decrypt",
	]);
	const plain = await crypto.subtle.decrypt(
		{ name: "AES-CBC", iv: raw.slice(0, 16) },
		key,
		raw.slice(16),
	);
	return new TextDecoder().decode(plain);
}

export async function readFeishu(
	request: Request,
	options: { verificationToken: string; encryptKey: string | null },
): Promise<FeishuCallback | null> {
	const body = await request.text();
	const envelope = v.safeParse(Encrypted, body);
	if (envelope.success && options.encryptKey === null) return null;
	const text =
		envelope.success && options.encryptKey !== null
			? await decryptFeishu(envelope.output.encrypt, options.encryptKey)
			: body;
	const data = v.parse(v.pipe(v.string(), v.parseJson()), text);

	const verification = v.safeParse(UrlVerification, data);
	if (verification.success)
		return verification.output.token === options.verificationToken
			? { kind: "challenge", challenge: verification.output.challenge }
			: null;

	const { header } = v.parse(Callback, data);
	if (header.token !== options.verificationToken) return null;
	if (options.encryptKey) {
		const timestamp = request.headers.get("x-lark-request-timestamp");
		const nonce = request.headers.get("x-lark-request-nonce");
		if (!timestamp || !nonce) return null;
		const expected = await feishuSignature(timestamp, nonce, options.encryptKey, body);
		if (request.headers.get("x-lark-signature") !== expected) return null;
	}

	if (header.event_type === "im.message.reaction.created_v1") {
		const event = v.parse(ReactionCreated, data).event;
		if (event.operator_type !== "user") return { kind: "ignored" };
		return {
			kind: "message",
			message: {
				kind: "reaction",
				channel: "feishu",
				senderId: event.user_id.open_id,
				eventId: header.event_id,
				messageId: event.message_id,
				chatId: null,
				emoji: event.reaction_type.emoji_type,
				sentAt: Number(event.action_time),
			},
		};
	}
	if (header.event_type !== "im.message.receive_v1") return { kind: "ignored" };
	const { sender, message } = v.parse(MessageReceived, data).event;
	if (message.chat_type !== "p2p") return { kind: "ignored" };
	const said = content(message.message_id, message.message_type, message.content);
	if (!said) return { kind: "ignored" };
	return {
		kind: "message",
		message: {
			kind: "text",
			channel: "feishu",
			senderId: sender.sender_id.open_id,
			eventId: header.event_id,
			messageId: message.message_id,
			address: { chatId: message.chat_id, replyTo: null },
			...said,
			quoted: message.parent_id ? message.parent_id : null,
			thread: null,
			origin: null,
			from: null,
			addressed: true,
			direct: true,
			sentAt: Number(header.create_time),
		},
	};
}

function content(
	messageId: string,
	type: string,
	raw: string,
): { text: string; attachment: Attachment | null } | null {
	if (type === "text") return { text: v.parse(TextContent, raw).text, attachment: null };
	if (type === "image")
		return {
			text: "",
			attachment: { kind: "image", ref: `${messageId}/${v.parse(ImageContent, raw).image_key}` },
		};
	if (type === "sticker")
		return {
			text: "",
			attachment: { kind: "sticker", emoji: null, ref: null, key: messageId },
		};
	if (type === "post") {
		const post = v.parse(PostContent, raw);
		const nodes = post.content.flat();
		const image = nodes.find((n) => "image_key" in n);
		const lines = post.content.map((line) =>
			line.map((n) => ("text" in n ? n.text : "user_name" in n ? `@${n.user_name}` : "")).join(""),
		);
		return {
			text: [post.title, ...lines].filter((line) => line.trim()).join("\n"),
			attachment: image ? { kind: "image", ref: `${messageId}/${image.image_key}` } : null,
		};
	}
	const what = UNREADABLE[type];
	return what ? { text: "", attachment: { kind: "unreadable", what } } : null;
}

const EMOJI: Record<Reaction, string> = {
	heart: "HEART",
	like: "THUMBSUP",
	laugh: "LAUGH",
	hug: "HUG",
	cry: "SOB",
	think: "THINKING",
	wow: "WOW",
	shy: "SHY",
	fire: "Fire",
	party: "PARTY",
};

const Uploaded = v.object({ data: v.object({ image_key: v.string() }) });

export interface FeishuConfig {
	appId: string;
	appSecret: string;
	verificationToken: string;
	encryptKey: string | null;
	apiBase: string;
}

const TOKEN_PATH = "/auth/v3/tenant_access_token/internal";

export function createFeishu(config: FeishuConfig): ChannelAdapter {
	let token: { value: string; expiresAt: number } | null = null;

	const api: $Fetch = ofetch.create({
		baseURL: config.apiBase,
		method: "POST",
		async onRequest({ request, options }) {
			if (request === TOKEN_PATH) return;
			options.headers.set("authorization", `Bearer ${await tenantToken()}`);
		},
		onResponse({ response, options }) {
			if (options.responseType === "blob") return;
			const result = v.parse(Result, response._data);
			if (result.code !== 0)
				throw new Error(`Feishu ${response.url} failed: ${result.code} ${result.msg}`);
		},
	});

	async function tenantToken(): Promise<string> {
		if (token && token.expiresAt > Date.now()) return token.value;
		const data = v.parse(
			TenantToken,
			await api(TOKEN_PATH, { body: { app_id: config.appId, app_secret: config.appSecret } }),
		);
		token = { value: data.tenant_access_token, expiresAt: Date.now() + (data.expire - 300) * 1000 };
		return token.value;
	}

	async function image(to: ChannelAddress, blob: Blob, name: string) {
		const form = new FormData();
		form.append("image_type", "message");
		form.append("image", blob, name);
		const { data } = v.parse(Uploaded, await api("/im/v1/images", { body: form }));
		const sent = await api("/im/v1/messages", {
			query: { receive_id_type: "chat_id" },
			body: {
				receive_id: to.chatId,
				msg_type: "image",
				content: JSON.stringify({ image_key: data.image_key }),
			},
		});
		return v.parse(Sent, sent).data.message_id;
	}

	const channel: Channel = {
		async send(to, text, quote) {
			const content = JSON.stringify({ text });
			const sent =
				quote === null
					? await api("/im/v1/messages", {
							query: { receive_id_type: "chat_id" },
							body: { receive_id: to.chatId, msg_type: "text", content },
						})
					: await api(`/im/v1/messages/${quote}/reply`, { body: { msg_type: "text", content } });
			return v.parse(Sent, sent).data.message_id;
		},
		async publish(chatId, text, picture) {
			if (picture !== null) await image({ chatId, replyTo: null }, picture, "drawing.jpg");
			return { id: await channel.send({ chatId, replyTo: null }, text, null), refused: null };
		},
		async sticker(to, url) {
			await image(to, await ofetch(url, { responseType: "blob" }), "sticker.webp");
		},
		photo: (to, blob) => image(to, blob, "drawing.jpg"),
		async typing() {},
		async react(_chatId, messageId, reaction) {
			await api(`/im/v1/messages/${messageId}/reactions`, {
				body: { reaction_type: { emoji_type: EMOJI[reaction] } },
			});
		},
		async unsend(_chatId, messageId) {
			await api(`/im/v1/messages/${messageId}`, { method: "DELETE" });
		},
		async image(ref) {
			const [messageId, key] = ref.split("/");
			return api(`/im/v1/messages/${messageId}/resources/${key}`, {
				method: "GET",
				query: { type: "image" },
				responseType: "blob",
			});
		},
		async approve() {
			throw new Error("Feishu has no join requests");
		},
		async remove() {
			throw new Error("Feishu has no channel members to remove");
		},
	};

	function webhook(onMessage: OnMessage): (request: Request) => Promise<Response> {
		return async (request) => {
			const callback = await readFeishu(request, config);
			if (!callback) return new Response("forbidden", { status: 403 });
			if (callback.kind === "challenge") return Response.json({ challenge: callback.challenge });
			if (callback.kind === "message") await onMessage(callback.message);
			return Response.json({});
		};
	}

	return { channel, webhook };
}
