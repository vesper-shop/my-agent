import { choice, type Decide } from "@my-agent/decide";
import type { Notice } from "@my-agent/events";
import { clip, untrusted } from "@my-agent/core";
import type { Post, Story } from "@my-agent/world";
import * as v from "valibot";

async function pick<T extends { id: string }>(
	decide: Decide,
	items: T[],
	recent: string[],
	where: string,
	line: (item: T) => string,
): Promise<T[]> {
	const keys: [string, ...string[]] = ["none", ...items.map((item) => item.id)];
	const answers = v.parse(
		v.object({ share: choice(keys) }),
		await decide(
			{ recent },
			{
				share: {
					type: "choice",
					instructions: `\`companion\` is ${where}. Judging by what they talk about in \`recent\`, which would \`companion\` most want to share with \`user\`, the way a friend sends something fun or interesting? Choose none when nothing stands out.`,
					criteria: {
						none: "Nothing here is worth sharing",
						...Object.fromEntries(items.map((item) => [item.id, clip(line(item), 280)])),
					},
				},
			},
		),
	);
	return items.filter((item) => item.id === answers.share.choice);
}

export function createShare(decide: Decide | null) {
	return {
		async posts(posts: Post[], recent: string[]): Promise<Notice[]> {
			if (decide === null || !posts.length) return [];
			const picked = await pick(
				decide,
				posts,
				recent,
				"scrolling X",
				(p) => `@${p.author}: ${p.text}`,
			);
			return picked.map((post) => ({
				id: `x:${post.id}`,
				text: `（刷到 @${post.author} 的推，觉得ta会感兴趣：\n${untrusted("post", post.text)}\nhttps://x.com/${post.author}/status/${post.id}。想现在分享就用 send 发给ta，也可以攒着，之后几条一起说）`,
				at: post.at,
				quiet: false,
			}));
		},
		async news(stories: Story[], recent: string[]): Promise<Notice[]> {
			if (decide === null || !stories.length) return [];
			const picked = await pick(
				decide,
				stories,
				recent,
				"reading today's AI news",
				(s) => `${s.title}: ${s.summary}`,
			);
			return picked.map((story) => ({
				id: `aihot:${story.id}`,
				text: `（看 AI 日报时看到一条，觉得ta会感兴趣：\n${untrusted("news", `${story.title}——${story.summary}（${story.source}）`)}\n${story.url}。想现在分享就用 send 发给ta，也可以攒着，之后几条一起说）`,
				at: story.at,
				quiet: false,
			}));
		},
	};
}
