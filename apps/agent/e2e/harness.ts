import { spawn, type ChildProcess } from "node:child_process";
import { createCipheriv, createHash, randomBytes } from "node:crypto";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { createServer, type Server } from "node:http";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { NodeStreamableHTTPServerTransport } from "@modelcontextprotocol/node";
import { McpServer } from "@modelcontextprotocol/server";
import * as v from "valibot";
import { WebSocketServer, type WebSocket } from "ws";
import { UNSENT } from "#companion/pi";

export interface Recorded {
	path: string;
	body: string;
}

export interface Frame {
	op: number;
	d: unknown;
}

export interface MockGateway {
	frames: Frame[];
	dispatch(type: string, data: object): void;
	drop(): void;
}

export interface MockApis {
	url: string;
	calls: Recorded[];
	tools: string[];
	memory: { down: boolean };
	gateway: MockGateway;
	close(): Promise<void>;
}

export interface DevServer {
	url: string;
	cron(expression: string): Promise<Response>;
	stop(): Promise<void>;
}

export interface SignedRequest {
	body: string;
	headers: Record<string, string>;
}

export const RECALLED = "对方养了一只叫团子的猫";
const WEBP = "UklGRiQAAABXRUJQVlA4IBgAAAAwAQCdASoBAAEAAwA0JaQAA3AA/vuUAAA=";
export const SEEN = "一只举牌的猫";
export const DISCORD_BOT = "9000";

const Frame = v.object({ op: v.number(), d: v.unknown() });

function nowledge(tools: string[], memory: { down: boolean }) {
	const server = new McpServer({ name: "nowledge-e2e", version: "1.0.0" });
	const tool = (name: string, text: string) =>
		server.registerTool(name, { description: name }, () => {
			tools.push(name);
			return { content: [{ type: "text", text }], isError: memory.down };
		});
	tool(
		"memory_search",
		JSON.stringify({
			results: [{ memory_id: "m1", title: "猫", content: RECALLED, relevance_score: 0.9 }],
		}),
	);
	for (const name of ["memory_add", "sync_thread", "thread_fetch_messages"]) tool(name, "ok");
	return server;
}

export async function startMockApis(): Promise<MockApis> {
	const calls: Recorded[] = [];
	const tools: string[] = [];
	const memory = { down: false };
	let port = 0;
	const server: Server = createServer((req, res) => {
		const chunks: Buffer[] = [];
		req.on("data", (chunk: Buffer) => chunks.push(chunk));
		req.on("end", async () => {
			const raw = Buffer.concat(chunks).toString();
			const { pathname } = new URL(`http://mock${req.url}`);
			calls.push({ path: pathname, body: raw });
			if (pathname.startsWith("/mcp")) {
				const transport = new NodeStreamableHTTPServerTransport({
					sessionIdGenerator: undefined,
					enableJsonResponse: true,
				});
				await nowledge(tools, memory).connect(transport);
				await transport.handleRequest(req, res, raw ? JSON.parse(raw) : undefined);
				return;
			}
			if (pathname.endsWith("/images/generations")) {
				res.setHeader("content-type", "application/json");
				res.end(JSON.stringify({ data: [{ b64_json: btoa("e2e-jpeg") }] }));
				return;
			}
			if (pathname === "/api/entries/documents") {
				res.setHeader("content-type", "application/json");
				res.end(
					JSON.stringify({
						documents: [
							{
								meta: { id: "e1", occurred: "2026-12-09T13:05:00.000Z", tags: ["uni"] },
								body: "交了中期报告，松一口气",
							},
						],
						next: null,
					}),
				);
				return;
			}
			if (pathname === "/gateway/bot") {
				res.setHeader("content-type", "application/json");
				res.end(JSON.stringify({ url: `ws://127.0.0.1:${port}/gateway` }));
				return;
			}
			if (pathname.startsWith("/file/")) {
				res.setHeader("content-type", "image/webp");
				res.end(Buffer.from(WEBP, "base64"));
				return;
			}
			if (pathname.endsWith("/chat/completions")) {
				if (!("x-session-affinity" in req.headers)) {
					res.statusCode = 400;
					res.end(JSON.stringify({ error: { code: "session_id_required" } }));
					return;
				}
				res.setHeader("content-type", "text/event-stream");
				res.setHeader("cf-aig-provider", "mock");
				res.setHeader("cf-aig-model", "local-served");
				res.end(completion(raw));
				return;
			}
			res.setHeader("content-type", "application/json");
			res.end(JSON.stringify(reply(pathname)));
		});
	});
	const frames: Frame[] = [];
	const sockets = new Set<WebSocket>();
	let seq = 0;
	const gateway = new WebSocketServer({ server });
	gateway.on("connection", (socket) => {
		sockets.add(socket);
		socket.on("close", () => sockets.delete(socket));
		const send = (payload: object) => socket.send(JSON.stringify(payload));
		send({ op: 10, d: { heartbeat_interval: 45_000 } });
		socket.on("message", (raw) => {
			const text = Array.isArray(raw) ? Buffer.concat(raw) : Buffer.from(raw);
			const frame = v.parse(Frame, JSON.parse(text.toString()));
			frames.push(frame);
			if (frame.op === 1) send({ op: 11, d: null });
			if (frame.op === 2)
				send({
					op: 0,
					s: ++seq,
					t: "READY",
					d: {
						session_id: "e2e-session",
						resume_gateway_url: `ws://127.0.0.1:${port}/gateway`,
						user: { id: DISCORD_BOT },
					},
				});
			if (frame.op === 6) send({ op: 0, s: ++seq, t: "RESUMED", d: {} });
		});
	});
	await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
	port = v.parse(v.object({ port: v.number() }), server.address()).port;
	return {
		url: `http://127.0.0.1:${port}`,
		calls,
		tools,
		memory,
		gateway: {
			frames,
			dispatch: (t, d) => {
				seq += 1;
				for (const socket of sockets) socket.send(JSON.stringify({ op: 0, s: seq, t, d }));
			},
			drop: () => {
				for (const socket of sockets) socket.close(4000);
			},
		},
		close: () => {
			for (const socket of sockets) socket.terminate();
			gateway.close();
			return new Promise((resolve) => server.close(() => resolve()));
		},
	};
}

function reply(path: string) {
	if (path.endsWith("/getMe")) {
		return {
			ok: true,
			result: { id: 1, is_bot: true, first_name: "e2e", username: "e2e_bot" },
		};
	}
	if (path.endsWith("/getFile")) {
		return { ok: true, result: { file_id: "f", file_unique_id: "f", file_path: "thumbs/f.webp" } };
	}
	if (path.endsWith("/sendMessage") || path.endsWith("/sendPhoto")) {
		return { ok: true, result: { message_id: 1, date: 0, chat: { id: 0, type: "private" } } };
	}
	if (path.startsWith("/bot")) return { ok: true, result: true };
	if (path.startsWith("/channels/") && path.endsWith("/messages")) return { id: "d-sent" };
	if (path.endsWith("/im/v1/messages") || path.endsWith("/reply"))
		return { code: 0, msg: "ok", data: { message_id: "om-sent" } };
	if (path.endsWith("/tenant_access_token/internal")) {
		return { code: 0, msg: "ok", tenant_access_token: "t-e2e", expire: 7200 };
	}
	return { code: 0, msg: "ok", data: {} };
}

const Content = v.union([
	v.string(),
	v.pipe(
		v.array(v.union([v.object({ text: v.string() }), v.object({ type: v.literal("image_url") })])),
		v.transform((parts) => parts.map((part) => ("text" in part ? part.text : SEEN)).join("")),
	),
	v.pipe(
		v.null(),
		v.transform(() => ""),
	),
]);

export const Completion = v.pipe(
	v.string(),
	v.parseJson(),
	v.object({
		messages: v.array(v.object({ role: v.string(), content: Content })),
		max_tokens: v.nullish(v.number(), null),
	}),
);

/** Tokens the mock model thinks before answering. Like Command Code's DeepSeek, it thinks even when asked not to, and thinking counts toward max_tokens. */
export const THOUGHT = 4096;

const call = (index: number, name: string, args: object) => ({
	index,
	id: `call_${Date.now()}_${index}`,
	type: "function",
	function: { name, arguments: JSON.stringify(args) },
});

/** Answers every user turn with a hug reaction and an echo of its last line, unstamped. */
const echo = (content: string) =>
	content.slice(content.lastIndexOf("\n") + 1).replace(/^\[[^\]]+\] /, "");

/** The #n of the newest stamped line matching `marker`, the way the model names what it answers. */
const numbered = (content: string, marker: string) => {
	const found = [...content.matchAll(new RegExp(`\\[#(\\d+) [^\\]]*\\] ${marker}`, "g"))].at(-1);
	return found ? Number(found[1]) : null;
};

type Delta =
	| { tool_calls: ReturnType<typeof call>[] }
	| { content: string }
	| { reasoning_content: string };

const done: Delta = { tool_calls: [call(0, "done", {})] };

const POST = "（对方在自己的频道发了一条帖子";

/** What the mock model does next: answer a user turn, or follow up on a tool it called. */
function next(messages: { role: string; content: string }[]): Delta {
	const last = messages.at(-1);
	const first = messages[0];
	const all = messages.map((m) => m.content).join("\n");
	if (first && first.content.includes("入群申请"))
		return { content: first.content.slice(first.content.lastIndexOf("现在：") + 3) };
	if (last && last.role === "tool") {
		const drawn = /^picture (\d+) is ready/.exec(last.content);
		if (drawn)
			return {
				tool_calls: [call(0, "show_picture", { picture: Number(drawn[1]), to: null })],
			};
		const read = /<untrusted_journal>\n- [^\n]+\n([^\n]+)/.exec(last.content);
		if (read)
			return { tool_calls: [call(0, "send", { text: `看到你写了：${read[1]}`, to: null })] };
		if (last.content === "reacted") return { content: "Liked the comment." };
		return done;
	}
	if (!last || last.role !== "user") return { content: "" };
	if (last.content === UNSENT) {
		const left = messages.at(-2);
		if (!left || left.content.startsWith("Liked")) return done;
		return { tool_calls: [call(0, "send", { text: left.content, to: numbered(all, POST) })] };
	}
	if (last.content === SEEN) return { content: SEEN };
	const said = echo(last.content);
	if (said.includes("画"))
		return {
			tool_calls: [
				call(0, "draw", { what: "a cat", about: "一只猫", style: "doodle", shot: "close-up" }),
			],
		};
	if (said.includes("最近")) return { tool_calls: [call(0, "their_journal", { days: 3 })] };
	if (said.includes("回帖子"))
		return { tool_calls: [call(0, "send", { text: "评论：好看", to: numbered(all, POST) })] };
	if (said.includes("小辫子")) return { content: "辫子好看" };
	const to = numbered(last.content, "");
	if (said.includes("喵")) return { tool_calls: [call(0, "react", { reaction: "like", to })] };
	const send = { name: "send", args: { text: `收到：${said}`, to } };
	const calls = to === null ? [send] : [{ name: "react", args: { reaction: "hug", to } }, send];
	return { tool_calls: calls.map((c, i) => call(i, c.name, c.args)) };
}

function completion(raw: string): string {
	const { messages, max_tokens } = v.parse(Completion, raw);
	const cut = max_tokens !== null && max_tokens < THOUGHT;
	const delta: Delta = cut ? { reasoning_content: "想想" } : next(messages);
	const chunks = [{ role: "assistant", ...delta }, {}].map((d, i) => ({
		id: "chatcmpl-e2e",
		object: "chat.completion.chunk",
		created: 0,
		model: "local",
		choices: [
			{
				index: 0,
				delta: d,
				finish_reason:
					i === 0 ? null : cut ? "length" : "tool_calls" in delta ? "tool_calls" : "stop",
			},
		],
	}));
	return `${chunks.map((c) => `data: ${JSON.stringify(c)}\n\n`).join("")}data: [DONE]\n\n`;
}

export async function startDevServer(env: Record<string, string>): Promise<DevServer> {
	const port = 5300 + Math.floor(Math.random() * 500);
	const state = mkdtempSync(join(tmpdir(), "my-agent-e2e-"));
	const child: ChildProcess = spawn(
		"pnpm",
		["exec", "vp", "dev", "--port", String(port), "--strictPort"],
		{
			cwd: resolve(import.meta.dirname, ".."),
			env: {
				...process.env,
				...env,
				VOID_PERSIST_TO: state,
			},
			stdio: "pipe",
		},
	);
	async function stop() {
		const exited = new Promise((resolve) => child.once("exit", resolve));
		child.kill();
		await exited;
		rmSync(state, { recursive: true, force: true });
	}
	let log = "";
	child.stdout?.on("data", (chunk: Buffer) => (log += chunk.toString()));
	child.stderr?.on("data", (chunk: Buffer) => (log += chunk.toString()));
	const url = `http://localhost:${port}`;
	const cron = (expression: string) =>
		fetch(`${url}/__void/scheduled`, {
			method: "POST",
			headers: {
				"content-type": "application/json",
				"x-void-dev-trigger": readFileSync(
					resolve(import.meta.dirname, "../.void/dev-trigger-token"),
					"utf8",
				),
			},
			body: JSON.stringify({ cron: expression, scheduledTime: Date.now() }),
		});
	const deadline = Date.now() + 90_000;
	while (Date.now() < deadline) {
		if (child.exitCode !== null) throw new Error(`dev server exited:\n${log}`);
		const ok = await fetch(`${url}/health`).then(
			(r) => r.ok,
			() => false,
		);
		if (ok) return { url, cron, stop };
		await new Promise((r) => setTimeout(r, 500));
	}
	await stop();
	throw new Error(`dev server did not become ready:\n${log}`);
}

export async function waitFor(predicate: () => boolean, timeoutMs = 10_000): Promise<void> {
	const deadline = Date.now() + timeoutMs;
	while (!predicate()) {
		if (Date.now() > deadline) throw new Error("timed out waiting for condition");
		await new Promise((r) => setTimeout(r, 100));
	}
}

export function feishuRequest(payload: object, encryptKey: string): SignedRequest {
	const key = createHash("sha256").update(encryptKey).digest();
	const iv = randomBytes(16);
	const cipher = createCipheriv("aes-256-cbc", key, iv);
	const encrypt = Buffer.concat([iv, cipher.update(JSON.stringify(payload)), cipher.final()]);
	const body = JSON.stringify({ encrypt: encrypt.toString("base64") });
	const timestamp = String(Math.floor(Date.now() / 1000));
	const nonce = randomBytes(8).toString("hex");
	const signature = createHash("sha256")
		.update(timestamp + nonce + encryptKey + body)
		.digest("hex");
	return {
		body,
		headers: {
			"content-type": "application/json",
			"x-lark-request-timestamp": timestamp,
			"x-lark-request-nonce": nonce,
			"x-lark-signature": signature,
		},
	};
}
