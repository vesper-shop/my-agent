/// <reference types="node" />
import { createServer } from "node:http";
import { DatabaseSync } from "node:sqlite";
import * as v from "valibot";
import type { Sql, Tool } from "./index";

const Blob = v.pipe(
	v.instance(Uint8Array),
	v.transform((bytes) => bytes.slice().buffer),
);
const Rows = v.array(v.record(v.string(), v.union([v.string(), v.number(), v.null(), Blob])));

export function nodeSql(): Sql {
	const db = new DatabaseSync(":memory:");
	return {
		exec(query, ...bindings) {
			const statement = db.prepare(query);
			const params = bindings.map((b) => (b instanceof ArrayBuffer ? new Uint8Array(b) : b));
			if (!statement.columns().length) {
				statement.run(...params);
				return { toArray: () => [] };
			}
			const rows = v.parse(Rows, statement.all(...params));
			return { toArray: () => rows };
		},
	};
}

export function toolNamed(tools: Tool[], name: string): Tool {
	const found = tools.find((t) => t.name === name);
	if (!found) throw new Error(`No ${name} tool`);
	return found;
}

export interface Call {
	method: string;
	path: string;
	body: string;
	authorization: string | null;
}

export interface Api {
	url: string;
	calls: Call[];
	bodies(suffix: string): object[];
	close(): Promise<void>;
}

export async function serveApi(answer: (path: string) => object | Uint8Array): Promise<Api> {
	const calls: Call[] = [];
	const server = createServer((req, res) => {
		let body = "";
		req.on("data", (chunk: Buffer) => (body += chunk.toString()));
		req.on("end", () => {
			const { pathname } = new URL(`http://api${req.url}`);
			const { authorization } = req.headers;
			calls.push({
				method: req.method === undefined ? "GET" : req.method,
				path: pathname,
				body,
				authorization: authorization === undefined ? null : authorization,
			});
			const answered = answer(pathname);
			if (answered instanceof Uint8Array) {
				res.setHeader("content-type", "image/png");
				res.end(answered);
				return;
			}
			res.setHeader("content-type", "application/json");
			res.end(JSON.stringify(answered));
		});
	});
	await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
	const { port } = v.parse(v.object({ port: v.number() }), server.address());
	return {
		url: `http://127.0.0.1:${port}`,
		calls,
		bodies: (suffix) =>
			calls
				.filter((call) => call.path.endsWith(suffix))
				.map((call) => v.parse(v.looseObject({}), JSON.parse(call.body))),
		close: () => new Promise((resolve) => server.close(() => resolve())),
	};
}
