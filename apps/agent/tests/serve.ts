/// <reference types="node" />
import { createServer } from "node:http";
import * as v from "valibot";

export interface Answer {
	status: number;
	headers: Record<string, string>;
	body: string;
}

export async function serve(answer: () => Answer) {
	const seen: { path: string; authorization: string; session: string; body: string }[] = [];
	const server = createServer((req, res) => {
		const chunks: Buffer[] = [];
		req.on("data", (chunk: Buffer) => chunks.push(chunk));
		req.on("end", () => {
			const raw = Buffer.concat(chunks).toString();
			const { authorization = "" } = req.headers;
			const session = v.parse(v.optional(v.string(), ""), req.headers["x-session-affinity"]);
			seen.push({ path: `${req.url}`, authorization, session, body: raw });
			const streaming = raw.includes('"stream":true');
			const { status, headers, body } = answer();
			res.statusCode = status;
			res.setHeader("content-type", streaming ? "text/event-stream" : "application/json");
			for (const [name, value] of Object.entries(headers)) res.setHeader(name, value);
			res.end(body);
		});
	});
	await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
	const { port } = v.parse(v.object({ port: v.number() }), server.address());
	return { seen, base: `http://127.0.0.1:${port}`, close: () => server.close() };
}

export const chunk = (delta: object, finish: string | null) =>
	`data: ${JSON.stringify({ id: "c", object: "chat.completion.chunk", created: 0, model: "local", choices: [{ index: 0, delta, finish_reason: finish }] })}\n\n`;
export const caption = (): Answer => ({
	status: 200,
	headers: {},
	body: `${chunk({ role: "assistant", content: "一张" }, null)}${chunk({ content: "猫图" }, "stop")}data: [DONE]\n\n`,
});
