import { ofetch } from "ofetch";
import * as v from "valibot";

export interface Entry {
	occurred: string;
	tags: string[];
	body: string;
}

export interface Holder {
	workspace: string;
	role: "owner" | "editor" | "viewer";
}

export interface Vesper {
	since(day: string): Promise<Entry[]>;
	holder(): Promise<Holder | null>;
}

const Documents = v.object({
	documents: v.array(
		v.object({
			meta: v.object({ occurred: v.string(), tags: v.array(v.string()) }),
			body: v.string(),
		}),
	),
});
const Workspace = v.object({
	workspace: v.object({ id: v.string() }),
	role: v.picklist(["owner", "editor", "viewer"]),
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
		async holder() {
			const response = await api.raw("/api/workspace", { ignoreResponseError: true });
			if (response.status === 401 || response.status === 403) return null;
			if (!response.ok) throw new Error(`Vesper answered ${response.status} for /api/workspace`);
			const { workspace, role } = v.parse(Workspace, response._data);
			return { workspace: workspace.id, role };
		},
	};
}
