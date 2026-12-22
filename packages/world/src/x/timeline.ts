import { FetchError } from "ofetch";
import * as v from "valibot";
import { profiles } from "./fx";

export interface Post {
	id: string;
	author: string;
	text: string;
	at: number;
}

const PAGE = 15;

const Statuses = v.object({
	results: v.array(
		v.object({
			id: v.string(),
			text: v.string(),
			created_timestamp: v.number(),
			author: v.object({ screen_name: v.string() }),
		}),
	),
});

export function createTimeline() {
	const api = profiles(1);
	return async function timeline(
		handles: string[],
		since: string | null,
	): Promise<{ posts: Post[]; since: string | null }> {
		const settled = await Promise.allSettled(
			handles.map((handle) => api(`/${handle}/statuses`, { query: { count: PAGE } })),
		);
		const pages = settled.flatMap((result) =>
			result.status === "fulfilled" ? [v.parse(Statuses, result.value).results] : [],
		);
		const broken = settled.flatMap((result) =>
			result.status === "fulfilled" ||
			(result.reason instanceof FetchError && result.reason.statusCode === 404)
				? []
				: [result.reason],
		);
		if (broken.length && !pages.length) throw broken[0];
		if (broken.length) console.warn("X accounts not read", broken.length);
		const all = new Map(pages.flat().map((p) => [p.id, p]));
		const ids = [...all.keys()].map(BigInt);
		if (!ids.length) return { posts: [], since };
		const newest = ids.reduce((a, b) => (b > a ? b : a));
		const posts = [...all.values()]
			.filter((p) => since === null || BigInt(p.id) > BigInt(since))
			.map((p) => ({
				id: p.id,
				author: p.author.screen_name,
				text: p.text,
				at: p.created_timestamp * 1000,
			}))
			.sort((a, b) => a.at - b.at)
			.slice(-PAGE);
		return { posts, since: newest.toString() };
	};
}
