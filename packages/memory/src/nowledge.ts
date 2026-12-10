import { Client, StreamableHTTPClientTransport } from "@modelcontextprotocol/client";
import type { Json } from "@my-agent/core";
import * as v from "valibot";

export interface NowledgeOptions {
	url: string;
	apiKey: string;
	space: string;
	source: string;
}

export interface Recalled {
	id: string;
	title: string | null;
	content: string;
	relevance: number;
}

export interface NewMemory {
	title: string;
	content: string;
	importance: number;
	labels: string[];
	unitType: "fact" | "preference" | "event" | "plan";
	eventStart: string | null;
}

export interface ThreadMessage {
	id: string;
	role: "user" | "assistant";
	text: string;
	at: number;
}

export interface Nowledge {
	search(query: string, limit: number, threshold: number): Promise<Recalled[]>;
	labeled(label: string, query: string): Promise<Recalled[]>;
	add(memory: NewMemory): Promise<void>;
	revise(id: string, title: string, content: string): Promise<void>;
	supersede(old: string, by: string, reason: string): Promise<void>;
	syncThread(id: string, title: string, messages: ThreadMessage[]): Promise<void>;
	readThread(id: string, offset: number): Promise<string>;
}

const Search = v.pipe(
	v.string(),
	v.parseJson(),
	v.object({
		results: v.array(
			v.object({
				memory_id: v.string(),
				title: v.nullable(v.string()),
				content: v.string(),
				relevance_score: v.number(),
			}),
		),
	}),
);

export function createNowledge({ url, apiKey, space, source }: NowledgeOptions): Nowledge {
	let session: Promise<Client> | null = null;

	function connect() {
		const client = new Client({ name: "my-agent", version: "1.0.0" });
		client.onclose = () => (session = null);
		client.onerror = () => (session = null);
		const transport = new StreamableHTTPClientTransport(new URL(`${url}/mcp/`), {
			requestInit: { headers: { Authorization: `Bearer ${apiKey}` } },
			fetch: (input, init) =>
				init !== undefined && init.method === "GET"
					? Promise.resolve(new Response(null, { status: 405 }))
					: fetch(input, init),
		});
		return client.connect(transport).then(() => client);
	}

	async function text(name: string, args: Record<string, Json>): Promise<string> {
		if (!session) session = connect();
		const result = await (await session).callTool({ name, arguments: args });
		const body = result.content
			.flatMap((part) => (part.type === "text" ? [part.text] : []))
			.join("\n");
		if (result.isError) throw new Error(`Nowledge Mem ${name} failed: ${body}`);
		return body;
	}

	const recalled = (body: string) =>
		v.parse(Search, body).results.map((r) => ({
			id: r.memory_id,
			title: r.title,
			content: r.content,
			relevance: r.relevance_score,
		}));

	return {
		search: async (query, limit, threshold) =>
			recalled(
				await text("memory_search", {
					query: query.slice(0, 500),
					limit,
					confidence_threshold: threshold,
					space_id: space,
				}),
			),
		labeled: async (label, query) =>
			recalled(
				await text("memory_search", {
					query: query.slice(0, 500),
					filter_labels: label,
					limit: 20,
					space_id: space,
				}),
			),
		async revise(id, title, content) {
			await text("memory_update", {
				memory_id: id,
				title,
				content,
				space_id: space,
			});
		},
		async supersede(old, by, reason) {
			await text("memory_supersede", { old_memory_id: old, new_memory_id: by, reason });
		},
		async add(memory) {
			await text("memory_add", {
				title: memory.title,
				content: memory.content,
				importance: memory.importance,
				labels: memory.labels.join(","),
				unit_type: memory.unitType,
				event_start: memory.eventStart,
				space_id: space,
			});
		},
		async syncThread(id, title, messages) {
			await text("sync_thread", {
				thread_id: id,
				source,
				title,
				space_id: space,
				messages: messages.map((m) => ({
					id: m.id,
					role: m.role,
					content: m.text,
					timestamp: new Date(m.at).toISOString(),
				})),
			});
		},
		readThread: (id, offset) =>
			text("thread_fetch_messages", { thread_id: id, offset, limit: 30, space_id: space }),
	};
}
