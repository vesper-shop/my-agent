import { HOUR, tool } from "@my-agent/core";
import * as v from "valibot";
import { createAccount, type Account } from "./account";
import { createStatus, type Status } from "./status";
import { createTimeline, type Post } from "./timeline";

export type { Account } from "./account";
export { retell } from "./retell";
export { statusLinks, type Status } from "./status";
export type { Post } from "./timeline";

export interface X {
	timeline(
		handles: string[],
		since: string | null,
	): Promise<{ posts: Post[]; since: string | null }>;
	status(handle: string, id: string): Promise<Status>;
	account(owner: string, handle: string): Promise<Account | null>;
}

const SAMPLE = 10;

export function createX(): X {
	return { timeline: createTimeline(), status: createStatus(), account: createAccount() };
}

export function sample(handles: string[], random: () => number) {
	return handles
		.map((handle) => ({ handle, r: random() }))
		.sort((a, b) => a.r - b.r)
		.slice(0, SAMPLE)
		.map(({ handle }) => handle);
}

export interface Following {
	x: X;
	handles: string[];
	random: () => number;
	clock: () => number;
}

export function following({ x, handles, random, clock }: Following) {
	return tool(
		"timeline",
		"See what the people the user follows on X posted lately: a random handful of them, or one account by handle. Use it whenever they ask about X or Twitter; never make posts up.",
		v.object({ handle: v.nullish(v.string(), null) }),
		async ({ handle }) => {
			const picked = handle === null ? sample(handles, random) : [handle.replace(/^@/, "")];
			const { posts } = await x.timeline(picked, null);
			if (!posts.length) return `${picked.map((h) => `@${h}`).join(" ")} 最近没有发推`;
			return posts
				.reverse()
				.map((p) => {
					const hours = Math.round((clock() - p.at) / HOUR);
					const ago = hours < 24 ? `${hours} 小时前` : `${Math.round(hours / 24)} 天前`;
					return `- @${p.author}（${ago}）：${p.text} https://x.com/${p.author}/status/${p.id}`;
				})
				.join("\n");
		},
	);
}
