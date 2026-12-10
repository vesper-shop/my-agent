import type { AssistantMessage, ImageContent } from "@earendil-works/pi-ai";
import { createModels } from "@earendil-works/pi-ai/models";
import { fauxAssistantMessage, fauxProvider } from "@earendil-works/pi-ai/providers/faux";
/// <reference types="node" />
import { createServer } from "node:http";
import * as v from "valibot";
import { describe as suite, expect, it } from "vite-plus/test";
import { describe, openAiCompatible, workersPaint, type ModelSetup } from "#companion/models";

function setup(answer: AssistantMessage): ModelSetup {
	const faux = fauxProvider();
	const models = createModels();
	models.setProvider(faux.provider);
	faux.setResponses([answer]);
	const model = faux.getModel();
	return { models, model };
}

const image: ImageContent = { type: "image", data: "AQID", mimeType: "image/png" };

suite("describe", () => {
	it("caption", async () => {
		expect(await describe(setup(fauxAssistantMessage(" 一只橘猫趴在窗台上 \n")), image)).toBe(
			"一只橘猫趴在窗台上",
		);
	});

	it("failure", async () => {
		const failed = fauxAssistantMessage("", { stopReason: "error", errorMessage: "too large" });
		await expect(describe(setup(failed), image)).rejects.toThrow("too large");
	});
});

suite("openAiCompatible", () => {
	it("streams a caption from the endpoint", async () => {
		const seen: string[] = [];
		const server = createServer((req, res) => {
			let raw = "";
			req.on("data", (chunk: Buffer) => (raw += chunk.toString()));
			req.on("end", () => {
				seen.push(`${req.url} ${req.headers.authorization}`, raw);
				const chunk = (delta: object, finish: string | null) =>
					`data: ${JSON.stringify({ id: "c", object: "chat.completion.chunk", created: 0, model: "local", choices: [{ index: 0, delta, finish_reason: finish }] })}\n\n`;
				res.setHeader("content-type", "text/event-stream");
				res.end(
					`${chunk({ role: "assistant", content: "一张" }, null)}${chunk({ content: "猫图" }, "stop")}data: [DONE]\n\n`,
				);
			});
		});
		await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
		const { port } = v.parse(v.object({ port: v.number() }), server.address());
		try {
			expect(await describe(openAiCompatible(`http://127.0.0.1:${port}/v1`), image)).toBe(
				"一张猫图",
			);
		} finally {
			server.close();
		}
		expect(seen[0]).toBe("/v1/chat/completions Bearer none");
		expect(JSON.parse(seen[1] ?? "{}")).toMatchObject({ model: "local", stream: true });
	});
});

suite("workersPaint", () => {
	it("sends the prompt as multipart and decodes the image", async () => {
		const fields: [string, string][] = [];
		const paint = workersPaint(async ({ multipart }) => {
			const form = await new Response(multipart.body, {
				headers: { "content-type": multipart.contentType },
			}).formData();
			for (const [key, value] of form) if (typeof value === "string") fields.push([key, value]);
			return { image: btoa("jpeg-bytes") };
		});
		const image = await paint("a cat");
		expect(fields).toEqual([
			["prompt", "a cat"],
			["width", "1024"],
			["height", "1024"],
		]);
		expect(image.type).toBe("image/jpeg");
		expect(await image.text()).toBe("jpeg-bytes");
	});

	it("fails without an image", async () => {
		await expect(workersPaint(async () => ({}))("a cat")).rejects.toThrow(
			"Image generation returned no image",
		);
	});
});
