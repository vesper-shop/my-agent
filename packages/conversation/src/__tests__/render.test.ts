import type { InboundReaction, InboundText } from "@my-agent/channels";
import { describe, expect, it } from "vite-plus/test";
import { said } from "../render";

const base = { senderId: "42", eventId: "1", messageId: "1", sentAt: 0 };
const text = (fields: Partial<InboundText>): InboundText => ({
	...base,
	channel: "telegram",
	kind: "text",
	address: { chatId: "42", replyTo: null },
	text: "在吗",
	attachment: null,
	quoted: null,
	thread: null,
	origin: null,
	from: null,
	addressed: true,
	direct: true,
	...fields,
});

describe("said", () => {
	it("text", () => {
		expect(said(text({}), { quoted: null, seen: null, linked: [], comment: false })).toBe("在吗");
	});

	it("post", () => {
		expect(
			said(text({ kind: "post", text: "新帖子" }), {
				quoted: null,
				seen: null,
				linked: [],
				comment: false,
			}),
		).toMatch(/频道.*评论区[\s\S]*新帖子$/);
	});

	it("comment", () => {
		expect(
			said(text({ text: "好看" }), { quoted: null, seen: null, linked: [], comment: true }),
		).toMatch(/评论区[\s\S]*只留一条）\n好看$/);
	});

	it("linked", () => {
		expect(
			said(text({ text: "看这个" }), {
				quoted: null,
				seen: null,
				linked: ["（链接是@a 的推：「好」）"],
				comment: false,
			}),
		).toBe("看这个\n（链接是@a 的推：「好」）");
	});

	it("reaction", () => {
		const reaction: InboundReaction = {
			...base,
			channel: "telegram",
			kind: "reaction",
			chatId: "42",
			emoji: "❤",
		};
		expect(said(reaction, { quoted: null, seen: null, linked: [], comment: false })).toContain(
			"点了 ❤",
		);
	});

	it("image", () => {
		const photo = text({ text: "晚霞", attachment: { kind: "image", ref: "f" } });
		expect(said(photo, { quoted: null, seen: "橙红色的天空", linked: [], comment: false })).toBe(
			"（发来一张图片：橙红色的天空）\n晚霞",
		);
		expect(said(photo, { quoted: null, seen: null, linked: [], comment: false })).toContain(
			"没能看清",
		);
	});

	it("frame", () => {
		const gif = text({ text: "", attachment: { kind: "frame", ref: "t", what: "animation" } });
		expect(said(gif, { quoted: null, seen: "一只猫在转圈", linked: [], comment: false })).toBe(
			"（发来一个动图，你只看得到其中一帧：一只猫在转圈）",
		);
		expect(said(gif, { quoted: null, seen: null, linked: [], comment: false })).toBe(
			"（发来一个动图，你看不了）",
		);
	});

	it("sticker", () => {
		const sticker = (emoji: string | null) =>
			text({ text: "", attachment: { kind: "sticker", emoji, ref: "t", key: "u" } });
		const context = { quoted: null, linked: [], comment: false };
		expect(said(sticker("😂"), { ...context, seen: null })).toBe("（发来一个表情包：😂）");
		expect(said(sticker(null), { ...context, seen: null })).toBe("（发来一个表情包）");
		expect(said(sticker("😂"), { ...context, seen: "一只举牌的猫" })).toBe(
			"（发来一个表情包：😂，画的是一只举牌的猫）",
		);
	});

	it("who speaks in a group", () => {
		const context = { quoted: null, seen: null, linked: [], comment: true };
		const group = { direct: false, address: { chatId: "-100", replyTo: "1" } };
		expect(said(text({ ...group, from: "aiden" }), context)).toMatch(/^aiden：/);
		expect(said(text({ ...group, from: null }), context)).toMatch(/^ta：/);
		expect(said(text({ from: null }), context)).not.toMatch(/^ta：/);
	});

	it("unreadable", () => {
		const voice = text({ text: "", attachment: { kind: "unreadable", what: "voice" } });
		expect(said(voice, { quoted: null, seen: null, linked: [], comment: false })).toBe(
			"（发来一段语音，你听不了）",
		);
	});

	it("group", () => {
		expect(
			said(text({ from: "小林", addressed: false }), {
				quoted: null,
				seen: null,
				linked: [],
				comment: false,
			}),
		).toBe("小林：在吗");
	});

	it("quote", () => {
		const reply = text({ quoted: "5" });
		expect(
			said(reply, {
				quoted: { role: "assistant", text: "明天要考试吗" },
				seen: null,
				linked: [],
				comment: false,
			}),
		).toBe("（引用了你说的「明天要考试吗」）\n在吗");
		expect(
			said(reply, {
				quoted: { role: "user", text: "早".repeat(50) },
				seen: null,
				linked: [],
				comment: false,
			}),
		).toMatch(/自己说的「早+…」/);
		expect(said(reply, { quoted: null, seen: null, linked: [], comment: false })).toContain(
			"更早的消息",
		);
	});
});
