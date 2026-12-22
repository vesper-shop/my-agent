import { clip } from "@my-agent/core";
import type { InboundMessage, Unreadable } from "@my-agent/channels";

export type Role = "user" | "assistant";

export interface Quoted {
	role: Role;
	text: string;
}

const UNREADABLE: Record<Unreadable, string> = {
	voice: "一段语音，你听不了",
	audio: "一段音频，你听不了",
	video: "一段视频，你看不了",
	animation: "一个动图，你看不了",
	file: "一个文件，你打不开",
	poll: "一个投票，你看不到选项",
	location: "一个位置",
	contact: "一张名片",
};

const MOVING = { animation: "一个动图", video: "一段视频" };

export interface Context {
	quoted: Quoted | null;
	seen: string | null;
	linked: string[];
	comment: boolean;
}

export function said(message: InboundMessage, { quoted, seen, linked, comment }: Context): string {
	if (message.kind === "reaction")
		return quoted === null
			? `（对方给你的消息点了 ${message.emoji}）`
			: `（对方点了 ${message.emoji}，在${quoted.role === "assistant" ? "你说的" : ""}「${clip(quoted.text, 40)}」上）`;
	const parts: string[] = [];
	if (message.kind === "post")
		parts.push(
			"（对方在自己的频道发了一条帖子。你的回复是评论区里的一条评论，不是聊天：像刷到朋友的帖子那样，只留一条）",
		);
	else if (comment)
		parts.push("（这是对方频道帖子评论区里的留言。你的回复也是一条评论，只留一条）");
	if (quoted)
		parts.push(
			`（引用了${quoted.role === "assistant" ? "你" : "自己"}说的「${clip(quoted.text, 40)}」）`,
		);
	else if (message.quoted !== null) parts.push("（引用了一条更早的消息）");
	const { attachment } = message;
	if (attachment && attachment.kind === "image")
		parts.push(seen === null ? "（发来一张图片，你没能看清）" : `（发来一张图片：${seen}）`);
	if (attachment && attachment.kind === "frame")
		parts.push(
			seen === null
				? `（发来${UNREADABLE[attachment.what]}）`
				: `（发来${MOVING[attachment.what]}，你只看得到其中一帧：${seen}）`,
		);
	if (attachment && attachment.kind === "sticker")
		parts.push(
			`（发来一个表情包${attachment.emoji ? `：${attachment.emoji}` : ""}${seen === null ? "" : `，画的是${seen}`}）`,
		);
	if (attachment && attachment.kind === "unreadable")
		parts.push(`（发来${UNREADABLE[attachment.what]}）`);
	if (message.text) parts.push(message.text);
	parts.push(...linked);
	const said = parts.join("\n");
	const who =
		message.from !== null ? message.from : message.direct || message.kind === "post" ? null : "ta";
	return who === null ? said : `${who}：${said}`;
}
