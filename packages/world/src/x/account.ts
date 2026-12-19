import { FetchError } from "ofetch";
import * as v from "valibot";
import { profiles } from "./fx";

export interface Account {
	followed: boolean;
	bio: string | null;
	posts: string[];
	follows: string[];
}

const PAGE = 100;
const POSTS = 10;
const FOLLOWS = 50;

const User = v.object({ screen_name: v.string(), description: v.nullable(v.string()) });
const Page = v.object({
	results: v.array(User),
	cursor: v.object({ bottom: v.nullable(v.string()) }),
});
const Statuses = v.object({ results: v.array(v.object({ text: v.string(), author: User })) });

export function createAccount() {
	const api = profiles(10);
	async function followed(owner: string, handle: string) {
		const seen = new Set<string>();
		let cursor: string | null = null;
		for (;;) {
			const query: Record<string, string | number> =
				cursor === null ? { count: PAGE } : { count: PAGE, cursor };
			const page = v.parse(Page, await api(`/${owner}/following`, { query }));
			if (page.results.some((u) => u.screen_name.toLowerCase() === handle)) return true;
			const next = page.cursor.bottom;
			if (!page.results.length || next === null || seen.has(next)) return false;
			seen.add(next);
			cursor = next;
		}
	}
	return async function account(owner: string, handle: string): Promise<Account | null> {
		const wanted = handle.toLowerCase();
		const follows = await api(`/${handle}/following`, { query: { count: FOLLOWS } }).then(
			(page) => v.parse(Page, page).results,
			(error) => {
				if (error instanceof FetchError && error.statusCode === 404) return null;
				throw error;
			},
		);
		if (follows === null) return null;
		const own = v
			.parse(Statuses, await api(`/${handle}/statuses`, { query: { count: POSTS } }))
			.results.filter((p) => p.author.screen_name.toLowerCase() === wanted);
		const [first] = own;
		return {
			followed: await followed(owner, wanted),
			bio: first ? first.author.description : null,
			posts: own.map((p) => p.text),
			follows: follows.map((u) =>
				u.description === null ? `@${u.screen_name}` : `@${u.screen_name}: ${u.description}`,
			),
		};
	};
}
