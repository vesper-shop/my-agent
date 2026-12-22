import { createCipheriv, createHash } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vite-plus/test";
import { createFeishu, decryptFeishu, feishuSignature, readFeishu } from "..";
import { serveApi, type Api } from "@my-agent/core/testing";

const event = {
	schema: "2.0",
	header: {
		event_id: "ev1",
		event_type: "im.message.receive_v1",
		token: "vt",
		create_time: "1700000000000",
	},
	event: {
		sender: { sender_id: { open_id: "ou_1" } },
		message: {
			message_id: "om_1",
			chat_id: "oc_1",
			chat_type: "p2p",
			message_type: "text",
			content: JSON.stringify({ text: "在吗" }),
		},
	},
};

describe("feishu", () => {
	it("decrypt", async () => {
		expect(await decryptFeishu("P37w+VZImNgPEO1RBhJ6RtKl7n6zymIbEG1pReEzghk=", "test key")).toBe(
			"hello world",
		);
	});

	it("checks the signature", async () => {
		const body = JSON.stringify(event);
		const signature = await feishuSignature("1", "n", "ek", body);
		const request = (sig: string) =>
			new Request("https://x/webhooks/feishu", {
				method: "POST",
				body,
				headers: {
					"x-lark-request-timestamp": "1",
					"x-lark-request-nonce": "n",
					"x-lark-signature": sig,
				},
			});
		const options = { verificationToken: "vt", encryptKey: "ek" };
		expect(await readFeishu(request(signature), options)).toMatchObject({ kind: "message" });
		expect(await readFeishu(request("bad"), options)).toBeNull();
	});

	it("p2p text", async () => {
		const request = new Request("https://x/webhooks/feishu", {
			method: "POST",
			body: JSON.stringify(event),
		});
		expect(await readFeishu(request, { verificationToken: "vt", encryptKey: null })).toEqual({
			kind: "message",
			message: {
				kind: "text",
				channel: "feishu",
				senderId: "ou_1",
				eventId: "ev1",
				messageId: "om_1",
				chatId: "oc_1",
				topic: null,
				thread: null,
				text: "在吗",
				attachment: null,
				quoted: null,
				origin: null,
				from: null,
				addressed: true,
				direct: true,
				sentAt: 1700000000000,
			},
		});
	});

	const received = (fields: object) =>
		readFeishu(
			new Request("https://x/webhooks/feishu", {
				method: "POST",
				body: JSON.stringify({
					...event,
					event: { ...event.event, message: { ...event.event.message, ...fields } },
				}),
			}),
			{ verificationToken: "vt", encryptKey: null },
		);

	it("image", async () => {
		const image = { message_type: "image", content: JSON.stringify({ image_key: "img_k" }) };
		expect(await received(image)).toMatchObject({
			message: { text: "", attachment: { kind: "image", ref: "om_1/img_k" } },
		});
	});

	it("sticker in", async () => {
		const sticker = { message_type: "sticker", content: JSON.stringify({ file_key: "f" }) };
		expect(await received(sticker)).toMatchObject({
			message: { attachment: { kind: "sticker", emoji: null } },
		});
	});

	it("quote", async () => {
		expect(await received({ parent_id: "om_0" })).toMatchObject({ message: { quoted: "om_0" } });
	});

	it("unreadable", async () => {
		const audio = { message_type: "audio", content: JSON.stringify({ file_key: "f" }) };
		expect(await received(audio)).toMatchObject({
			message: { text: "", attachment: { kind: "unreadable", what: "voice" } },
		});
		const card = { message_type: "interactive", content: "{}" };
		expect(await received(card)).toEqual({ kind: "ignored" });
	});

	it("post", async () => {
		const content = JSON.stringify({
			title: "周末",
			content: [
				[
					{ tag: "at", user_id: "ou_b", user_name: "柒夜" },
					{ tag: "text", text: " 看这个 " },
					{ tag: "a", text: "链接", href: "https://x" },
				],
				[{ tag: "img", image_key: "img_1" }],
				[{ tag: "emotion", emoji_type: "SMILE" }],
			],
		});
		expect(await received({ message_type: "post", content })).toMatchObject({
			message: {
				text: "周末\n@柒夜 看这个 链接",
				attachment: { kind: "image", ref: expect.stringMatching(/\/img_1$/) },
			},
		});
	});

	it("encrypted events need the key and a signature", async () => {
		const key = createHash("sha256").update("ek").digest();
		const iv = Buffer.alloc(16, 1);
		const cipher = createCipheriv("aes-256-cbc", key, iv);
		const sealed = Buffer.concat([iv, cipher.update(JSON.stringify(event)), cipher.final()]);
		const body = JSON.stringify({ encrypt: sealed.toString("base64") });
		const request = (headers: Record<string, string>) =>
			new Request("https://x/webhooks/feishu", { method: "POST", body, headers });
		const signature = await feishuSignature("1", "n", "ek", body);
		const signed = {
			"x-lark-request-timestamp": "1",
			"x-lark-request-nonce": "n",
			"x-lark-signature": signature,
		};
		const keyed = { verificationToken: "vt", encryptKey: "ek" };
		expect(await readFeishu(request(signed), keyed)).toMatchObject({
			message: { text: "在吗" },
		});
		expect(await readFeishu(request({}), keyed)).toBeNull();
		expect(await readFeishu(request(signed), { ...keyed, encryptKey: null })).toBeNull();
	});

	it("a challenge with the wrong token", async () => {
		const request = new Request("https://x/webhooks/feishu", {
			method: "POST",
			body: JSON.stringify({ type: "url_verification", challenge: "c", token: "bad" }),
		});
		expect(await readFeishu(request, { verificationToken: "vt", encryptKey: null })).toBeNull();
	});

	it("ignores other events and group chats", async () => {
		const read = (body: object) =>
			readFeishu(
				new Request("https://x/webhooks/feishu", { method: "POST", body: JSON.stringify(body) }),
				{ verificationToken: "vt", encryptKey: null },
			);
		expect(
			await read({ ...event, header: { ...event.header, event_type: "im.chat.updated_v1" } }),
		).toEqual({ kind: "ignored" });
		expect(await received({ chat_type: "group" })).toEqual({ kind: "ignored" });
	});

	it("post without a picture", async () => {
		const content = JSON.stringify({ title: "", content: [[{ tag: "text", text: "晚安" }]] });
		expect(await received({ message_type: "post", content })).toMatchObject({
			message: { text: "晚安", attachment: null },
		});
	});

	it("user reaction", async () => {
		const reaction = (operator: string) =>
			new Request("https://x/webhooks/feishu", {
				method: "POST",
				body: JSON.stringify({
					schema: "2.0",
					header: { ...event.header, event_type: "im.message.reaction.created_v1" },
					event: {
						message_id: "om_1",
						reaction_type: { emoji_type: "HEART" },
						operator_type: operator,
						user_id: { open_id: "ou_1" },
						app_id: "cli",
						action_time: "1700000000001",
					},
				}),
			});
		const options = { verificationToken: "vt", encryptKey: null };
		expect(await readFeishu(reaction("user"), options)).toEqual({
			kind: "message",
			message: {
				kind: "reaction",
				channel: "feishu",
				senderId: "ou_1",
				eventId: "ev1",
				messageId: "om_1",
				chatId: null,
				emoji: "HEART",
				sentAt: 1700000000001,
			},
		});
		expect(await readFeishu(reaction("app"), options)).toEqual({ kind: "ignored" });
	});
});

describe("feishu channel", () => {
	let api: Api;

	beforeAll(async () => {
		api = await serveApi((path) => {
			if (path.endsWith("/tenant_access_token/internal"))
				return { code: 0, msg: "ok", tenant_access_token: "t-1", expire: 7200 };
			if (path.includes("om_gone")) return { code: 230011, msg: "message recalled" };
			if (path.endsWith("/im/v1/images"))
				return { code: 0, msg: "ok", data: { image_key: "img_1" } };
			if (path.endsWith("/im/v1/messages") || path.endsWith("/reply"))
				return { code: 0, msg: "ok", data: { message_id: "om_sent" } };
			if (path.includes("/resources/")) return new Uint8Array([1, 2, 3]);
			return { code: 0, msg: "ok", data: {} };
		});
	});

	afterAll(() => api.close());

	const feishu = () =>
		createFeishu({
			appId: "cli",
			appSecret: "s",
			verificationToken: "vt",
			encryptKey: null,
			apiBase: api.url,
		});

	it("token cache", async () => {
		const { channel } = feishu();
		expect(await channel.send({ chatId: "oc_1", topic: null, post: null }, "早", null)).toBe(
			"om_sent",
		);
		await channel.send({ chatId: "oc_1", topic: null, post: null }, "晚安", null);
		expect(api.bodies("/tenant_access_token/internal")).toEqual([
			{ app_id: "cli", app_secret: "s" },
		]);
		expect(api.bodies("/im/v1/messages")).toEqual([
			{ receive_id: "oc_1", msg_type: "text", content: JSON.stringify({ text: "早" }) },
			{ receive_id: "oc_1", msg_type: "text", content: JSON.stringify({ text: "晚安" }) },
		]);
		expect(api.calls.at(-1)?.authorization).toBe("Bearer t-1");
	});

	it("send quote", async () => {
		await feishu().channel.send({ chatId: "oc_1", topic: null, post: null }, "早", "om_5");
		expect(api.bodies("/im/v1/messages/om_5/reply")).toEqual([
			{ msg_type: "text", content: JSON.stringify({ text: "早" }) },
		]);
	});

	it("unsend", async () => {
		await feishu().channel.unsend("oc_1", "om_sent");
		expect(api.calls.at(-1)).toMatchObject({ method: "DELETE", path: "/im/v1/messages/om_sent" });
	});

	it("image download", async () => {
		const image = await feishu().channel.image("om_1/img_k");
		expect(image.type).toBe("image/png");
		expect([...new Uint8Array(await image.arrayBuffer())]).toEqual([1, 2, 3]);
		expect(api.calls.at(-1)).toMatchObject({
			method: "GET",
			path: "/im/v1/messages/om_1/resources/img_k",
		});
	});

	it("reaction", async () => {
		await feishu().channel.react("oc_1", "om_1", "hug");
		expect(api.bodies("/im/v1/messages/om_1/reactions")).toEqual([
			{ reaction_type: { emoji_type: "HUG" } },
		]);
	});

	it("error code", async () => {
		await expect(feishu().channel.react("oc_1", "om_gone", "like")).rejects.toThrow(
			"230011 message recalled",
		);
	});

	it("sticker", async () => {
		await feishu().channel.sticker(
			{ chatId: "oc_1", topic: null, post: null },
			`${api.url}/sticker.webp`,
			null,
		);
		expect(api.calls.some((c) => c.path === "/sticker.webp")).toBe(true);
		expect(api.bodies("/im/v1/messages").at(-1)).toEqual({
			receive_id: "oc_1",
			msg_type: "image",
			content: JSON.stringify({ image_key: "img_1" }),
		});
	});

	it("photo", async () => {
		expect(
			await feishu().channel.photo(
				{ chatId: "oc_1", topic: null, post: null },
				new Blob(["jpeg"]),
				null,
			),
		).toBe("om_sent");
		const upload = api.calls.findLast((c) => c.path.endsWith("/im/v1/images"));
		expect(upload?.body).toContain('filename="drawing.jpg"');
		expect(api.bodies("/im/v1/messages").at(-1)).toEqual({
			receive_id: "oc_1",
			msg_type: "image",
			content: JSON.stringify({ image_key: "img_1" }),
		});
	});

	it("webhook", async () => {
		const received: string[] = [];
		const handle = feishu().webhook(async (m) => {
			if (m.kind !== "command") received.push(m.eventId);
		});
		const post = (body: object) =>
			handle(
				new Request("https://x/webhooks/feishu", { method: "POST", body: JSON.stringify(body) }),
			);
		expect((await post({ ...event, header: { ...event.header, token: "bad" } })).status).toBe(403);
		const challenge = await post({ type: "url_verification", challenge: "c-1", token: "vt" });
		expect(await challenge.json()).toEqual({ challenge: "c-1" });
		expect((await post(event)).status).toBe(200);
		const other = { ...event, header: { ...event.header, event_type: "im.chat.updated_v1" } };
		expect((await post(other)).status).toBe(200);
		expect(received).toEqual(["ev1"]);
		await feishu().channel.typing({ chatId: "oc_1", topic: null, post: null });
	});
});
