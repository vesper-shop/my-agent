import * as v from "valibot";
import { profiles } from "./fx";

export interface Linked {
	id: string;
	handle: string;
}

const LISTS = ["following", "followers"] as const;
const PAGE = 100;

const Page = v.object({
	results: v.array(v.object({ id: v.string(), screen_name: v.string() })),
	cursor: v.object({ bottom: v.nullable(v.string()) }),
});

export function createFollows() {
	const api = profiles(10);
	async function find(owner: string, list: (typeof LISTS)[number], handle: string) {
		const seen = new Set<string>();
		let cursor: string | null = null;
		for (;;) {
			const query: Record<string, string | number> =
				cursor === null ? { count: PAGE } : { count: PAGE, cursor };
			const page = v.parse(Page, await api(`/${owner}/${list}`, { query }));
			const found = page.results.find((u) => u.screen_name.toLowerCase() === handle);
			if (found) return { id: found.id, handle: found.screen_name };
			const next = page.cursor.bottom;
			if (!page.results.length || next === null || seen.has(next)) return null;
			seen.add(next);
			cursor = next;
		}
	}
	return async function linked(owner: string, handle: string): Promise<Linked | null> {
		for (const list of LISTS) {
			const found = await find(owner, list, handle.toLowerCase());
			if (found) return found;
		}
		return null;
	};
}
