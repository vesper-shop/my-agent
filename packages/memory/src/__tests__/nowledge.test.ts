/// <reference types="node" />
import { createServer } from "node:http";
import { NodeStreamableHTTPServerTransport } from "@modelcontextprotocol/node";
import { McpServer } from "@modelcontextprotocol/server";
import * as v from "valibot";
import { afterAll, beforeAll, describe, expect, it } from "vite-plus/test";
import type { Json } from "@my-agent/core";
import { createNowledge, type Nowledge } from "../nowledge";

const JsonValue: v.GenericSchema<Json> = v.lazy(() =>
	v.union([
		v.string(),
		v.number(),
		v.boolean(),
		v.null(),
		v.array(JsonValue),
		v.record(v.string(), JsonValue),
	]),
);
const Call = v.object({
	method: v.literal("tools/call"),
	params: v.object({ name: v.string(), arguments: v.record(v.string(), JsonValue) }),
});

const calls: v.InferOutput<typeof Call>["params"][] = [];
const auth: string[] = [];
const methods: string[] = [];
const ANSWERS: Record<string, { text: string; isError?: boolean }> = {
	memory_search: {
		text: JSON.stringify({
			results: [{ memory_id: "m1", title: null, content: "猫叫团子", relevance_score: 0.8 }],
		}),
	},
	memory_add: { text: "space is full", isError: true },
	sync_thread: { text: "ok" },
	thread_fetch_messages: { text: "user: 在吗" },
	memory_update: { text: "ok" },
	memory_supersede: { text: "ok" },
};

function mcp() {
	const server = new McpServer({ name: "nowledge-test", version: "1.0.0" });
	for (const [name, answer] of Object.entries(ANSWERS))
		server.registerTool(name, { description: name }, () => ({
			content: [{ type: "text", text: answer.text }],
			isError: answer.isError,
		}));
	return server;
}

const http = createServer((req, res) => {
	let raw = "";
	req.on("data", (chunk: Buffer) => (raw += chunk.toString()));
	req.on("end", async () => {
		if (req.method) methods.push(req.method);
		const body = raw ? JSON.parse(raw) : undefined;
		const call = v.safeParse(Call, body);
		if (call.success) calls.push(call.output.params);
		if (req.headers.authorization) auth.push(req.headers.authorization);
		const transport = new NodeStreamableHTTPServerTransport({
			sessionIdGenerator: undefined,
			enableJsonResponse: true,
		});
		await mcp().connect(transport);
		await transport.handleRequest(req, res, body);
	});
});

let nowledge: Nowledge;

beforeAll(async () => {
	await new Promise<void>((resolve) => http.listen(0, "127.0.0.1", resolve));
	const { port } = v.parse(v.object({ port: v.number() }), http.address());
	nowledge = createNowledge({
		url: `http://127.0.0.1:${port}`,
		apiKey: "key",
		space: "companion",
		source: "test",
	});
});

afterAll(() => {
	http.closeAllConnections();
	return new Promise<void>((resolve) => http.close(() => resolve()));
});

const last = () => calls.at(-1);

describe("nowledge", () => {
	it("search", async () => {
		expect(await nowledge.search("猫".repeat(600), 5, 0.6)).toEqual([
			{ id: "m1", title: null, content: "猫叫团子", relevance: 0.8 },
		]);
		expect(last()).toEqual({
			name: "memory_search",
			arguments: {
				query: "猫".repeat(500),
				limit: 5,
				confidence_threshold: 0.6,
				space_id: "companion",
			},
		});
		expect(auth.every((a) => a === "Bearer key")).toBe(true);
	});

	it("labeled", async () => {
		expect(await nowledge.labeled("profile", "对方")).toEqual([
			{ id: "m1", title: null, content: "猫叫团子", relevance: 0.8 },
		]);
		expect(last()).toMatchObject({
			arguments: { query: "对方", filter_labels: "profile", space_id: "companion" },
		});
	});

	it("error", async () => {
		await expect(
			nowledge.add({
				title: "t",
				content: "c",
				importance: 0.5,
				labels: ["diary", "x"],
				unitType: "event",
				eventStart: "2026-12-07",
			}),
		).rejects.toThrow("Nowledge Mem memory_add failed: space is full");
		expect(last()).toMatchObject({
			arguments: { labels: "diary,x", unit_type: "event", event_start: "2026-12-07" },
		});
	});

	it("revise and supersede", async () => {
		await nowledge.revise("m1", "2026-12-09", "猫叫团子，三岁");
		expect(last()).toEqual({
			name: "memory_update",
			arguments: {
				memory_id: "m1",
				title: "2026-12-09",
				content: "猫叫团子，三岁",
				space_id: "companion",
			},
		});
		await nowledge.supersede("m2", "m1", "重复");
		expect(last()).toEqual({
			name: "memory_supersede",
			arguments: { old_memory_id: "m2", new_memory_id: "m1", reason: "重复" },
		});
	});

	it("thread", async () => {
		await nowledge.syncThread("t-1", "聊天", [{ id: "a", role: "user", text: "在吗", at: 0 }]);
		expect(last()).toEqual({
			name: "sync_thread",
			arguments: {
				thread_id: "t-1",
				source: "test",
				title: "聊天",
				space_id: "companion",
				messages: [
					{ id: "a", role: "user", content: "在吗", timestamp: "1970-01-01T00:00:00.000Z" },
				],
			},
		});
		expect(await nowledge.readThread("t-1", 30)).toBe("user: 在吗");
		expect(last()).toMatchObject({ arguments: { thread_id: "t-1", offset: 30, limit: 30 } });
	});

	it("no standing stream", async () => {
		await nowledge.search("团子", 5, 0.5);
		expect(methods).toContain("POST");
		expect(methods).not.toContain("GET");
	});
});
