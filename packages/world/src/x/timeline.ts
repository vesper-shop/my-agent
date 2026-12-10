import { FetchError, ofetch } from "ofetch";
import * as v from "valibot";

export interface Post {
	id: string;
	author: string;
	text: string;
	at: number;
	reply: boolean;
	link: boolean;
}

const PAGE = 15;

const Statuses = v.object({
	results: v.array(
		v.object({
			id: v.string(),
			text: v.string(),
			created_timestamp: v.number(),
			author: v.object({ screen_name: v.string() }),
			replying_to: v.nullable(v.object({ status: v.string() })),
			raw_text: v.object({ facets: v.array(v.object({ type: v.string() })) }),
			quote: v.nullish(v.object({}), null),
		}),
	),
});

export function createTimeline() {
	const api = ofetch.create({
		baseURL: "https://api.fxtwitter.com/2/profile",
		timeout: 10_000,
		headers: { "User-Agent": "CompanionBot/1.0" },
		retry: 3,
		retryDelay: 1000,
		retryStatusCodes: [404, 500, 502, 503, 504],
	});
	return async function timeline(
		handles: string[],
		since: string | null,
	): Promise<{ posts: Post[]; since: string | null }> {
		const settled = await Promise.allSettled(
			handles.map((handle) => api(`/${handle}/statuses`, { query: { count: PAGE } })),
		);
		const pages = settled.map((result) => {
			if (result.status === "fulfilled") return v.parse(Statuses, result.value).results;
			if (result.reason instanceof FetchError && result.reason.statusCode === 404) return [];
			throw result.reason;
		});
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
				reply: p.replying_to !== null,
				link: p.quote !== null || p.raw_text.facets.some((f) => f.type === "url"),
			}))
			.sort((a, b) => a.at - b.at)
			.slice(-PAGE);
		return { posts, since: newest.toString() };
	};
}
