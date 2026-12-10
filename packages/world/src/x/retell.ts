import { clip, untrusted } from "@my-agent/core";
import type { Status } from "./status";

const TEXT = 400;

const COUNT: Record<Status["media"][number], string> = {
	photo: "张图",
	video: "段视频",
	gif: "个动图",
};

export function retell(status: Status): string {
	const parts = [`@${status.author} 的推`];
	if (status.views !== null) parts.push(`${status.views} 次浏览`);
	const kinds = [...new Set(status.media)].map(
		(kind) => `${status.media.filter((m) => m === kind).length} ${COUNT[kind]}`,
	);
	if (kinds.length) parts.push(`带 ${kinds.join("、")}`);
	const head = status.article
		? `${parts.join("，")}，是一篇长文《${status.article}》`
		: parts.join("，");
	const quote = status.quote
		? `\n引用了 @${status.quote.author}：\n${untrusted("post", clip(status.quote.text, TEXT))}`
		: "";
	return `（链接是${head}：\n${untrusted("post", clip(status.text, TEXT))}${quote}）`;
}
