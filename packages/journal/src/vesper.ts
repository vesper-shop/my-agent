import { ofetch } from "ofetch";
import * as v from "valibot";

export interface Entry {
	occurred: string;
	tags: string[];
	body: string;
}

export interface Vesper {
	since(day: string): Promise<Entry[]>;
}

const Documents = v.object({
	documents: v.array(
		v.object({
			meta: v.object({ occurred: v.string(), tags: v.array(v.string()) }),
			body: v.string(),
		}),
	),
});

export function createVesper({ base, token }: { base: string; token: string }): Vesper {
	const api = ofetch.create({
		baseURL: base,
		timeout: 10_000,
		headers: { Authorization: `Bearer ${token}` },
	});
	return {
		async since(day) {
			const { documents } = v.parse(
				Documents,
				await api("/api/entries/documents", { query: { fromDate: day } }),
			);
			return documents.map(({ meta, body }) => ({ ...meta, body }));
		},
	};
}
