import * as v from "valibot";
import type { AssistantMessage, ImageContent } from "@earendil-works/pi-ai";
import { createModels } from "@earendil-works/pi-ai/models";
import {
	fauxAssistantMessage,
	fauxProvider,
	fauxText,
	fauxThinking,
	fauxToolCall,
} from "@earendil-works/pi-ai/providers/faux";
import { describe as suite, expect, it } from "vite-plus/test";
import {
	converse,
	describe,
	gateway,
	localPaint,
	openAiCompatible,
	sight,
	workersPaint,
	type ModelSetup,
	type Served,
} from "#companion/models";
import { caption, chunk, serve } from "./serve";

const UUID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/;

function setup(...answers: AssistantMessage[]): ModelSetup {
	const faux = fauxProvider();
	const models = createModels();
	models.setProvider(faux.provider);
	faux.setResponses(answers);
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

	it("keeps only text from the answer", async () => {
		const answer = fauxAssistantMessage([fauxThinking("看看"), fauxText(" 窗台 ")]);
		expect(await describe(setup(answer), image)).toBe("窗台");
	});

	it("failure", async () => {
		const failed = fauxAssistantMessage("", { stopReason: "error", errorMessage: "too large" });
		await expect(describe(setup(failed), image)).rejects.toThrow("too large");
	});
});

suite("converse", () => {
	it("reply and recorded handle", async () => {
		const answer = fauxAssistantMessage([
			fauxText(" 我去看看 "),
			fauxToolCall("record_x", { handle: "@alice" }),
		]);
		expect(await converse(setup(answer), "system", "chat")).toEqual({
			text: "我去看看",
			handle: "@alice",
		});
	});

	it("speaks after recording silently", async () => {
		const recorded = fauxAssistantMessage(fauxToolCall("record_x", { handle: "alice" }), {
			stopReason: "toolUse",
		});
		expect(await converse(setup(recorded, fauxAssistantMessage("好，我去看看")), "s", "c")).toEqual(
			{
				text: "好，我去看看",
				handle: "alice",
			},
		);
	});

	it("reply only", async () => {
		expect(await converse(setup(fauxAssistantMessage("你的推特是？")), "s", "c")).toEqual({
			text: "你的推特是？",
			handle: null,
		});
	});

	it("silence and failure", async () => {
		await expect(converse(setup(fauxAssistantMessage("")), "s", "c")).rejects.toThrow(
			"said nothing",
		);
		const recorded = fauxAssistantMessage(fauxToolCall("record_x", { handle: "alice" }), {
			stopReason: "toolUse",
		});
		await expect(converse(setup(recorded, fauxAssistantMessage("")), "s", "c")).rejects.toThrow(
			"said nothing",
		);
		const failed = fauxAssistantMessage("", { stopReason: "error", errorMessage: "busy" });
		await expect(converse(setup(failed), "s", "c")).rejects.toThrow("busy");
	});
});

suite("sight", () => {
	it("hands the model a still jpeg no larger than it needs", async () => {
		const asked: (ImageTransform | ImageOutputOptions)[] = [];
		const transformer: ImageTransformer = {
			transform(transform) {
				asked.push(transform);
				return transformer;
			},
			draw: () => transformer,
			output: async (options) => {
				asked.push(options);
				return {
					response: () => new Response(),
					contentType: () => "image/jpeg",
					image: () => new Blob(["AQID"]).stream(),
				};
			},
		};
		const seen = await sight(
			{ input: () => transformer },
			new Blob(["webp"], { type: "image/webp" }),
		);
		expect(seen).toEqual({ type: "image", data: "AQID", mimeType: "image/jpeg" });
		expect(asked).toEqual([
			{ width: 1024, height: 1024, fit: "scale-down" },
			{ format: "image/jpeg", background: "#ffffff" },
		]);
	});
});

suite("openAiCompatible", () => {
	it("streams a caption from the endpoint", async () => {
		const { seen, base, close } = await serve(caption);
		try {
			expect(
				await describe(
					openAiCompatible(`${base}/v1`, async () => {}),
					image,
				),
			).toBe("一张猫图");
		} finally {
			close();
		}
		expect(seen.map((s) => [s.path, s.authorization])).toEqual([
			["/v1/chat/completions", "Bearer none"],
		]);
		expect(seen.map((s) => JSON.parse(s.body))).toEqual([
			expect.objectContaining({ model: "local", stream: true }),
		]);
	});
});

suite("gateway", () => {
	it("routes through the AI Gateway compat endpoint with its token", async () => {
		const { seen, base, close } = await serve(() => ({
			...caption(),
			headers: { "cf-aig-provider": "custom-opencode", "cf-aig-model": "deepseek-v4.1-flash" },
		}));
		const served: Served[] = [];
		const asked: string[] = [];
		const url = async (provider: string) => {
			asked.push(provider);
			return `${base}/${provider}`;
		};
		try {
			const setup = gateway({ url, token: "aig" }, "look", async (s) => {
				served.push(s);
			});
			expect(await describe(setup, image)).toBe("一张猫图");
		} finally {
			close();
		}
		expect(asked).toEqual(["compat"]);
		expect(seen.map((s) => [s.path, s.authorization])).toEqual([
			["/compat/chat/completions", "Bearer aig"],
		]);
		expect(seen.map((s) => JSON.parse(s.body))).toEqual([
			expect.objectContaining({ model: "dynamic/look" }),
		]);
		expect(served).toEqual([{ provider: "custom-opencode", model: "deepseek-v4.1-flash" }]);
	});

	it("image session", async () => {
		const { seen, base, close } = await serve(caption);
		const setup = gateway({ url: async () => base, token: "aig" }, "look", async () => {});
		try {
			await describe(setup, image);
			await describe(setup, image);
		} finally {
			close();
		}
		const sessions = seen.map((s) => s.session);
		expect(sessions).toEqual([expect.stringMatching(UUID), expect.stringMatching(UUID)]);
		expect(new Set(sessions).size).toBe(2);
	});

	it("join chat session", async () => {
		const recorded = `${chunk(
			{
				role: "assistant",
				tool_calls: [
					{
						index: 0,
						id: "call_1",
						type: "function",
						function: { name: "record_x", arguments: '{"handle":"alice"}' },
					},
				],
			},
			"tool_calls",
		)}data: [DONE]\n\n`;
		const { seen, base, close } = await serve(() =>
			seen.length === 1 ? { ...caption(), body: recorded } : caption(),
		);
		const setup = gateway({ url: async () => base, token: "aig" }, "companion", async () => {});
		try {
			expect(await converse(setup, "system", "chat")).toEqual({
				text: "一张猫图",
				handle: "alice",
			});
		} finally {
			close();
		}
		const sessions = seen.map((s) => s.session);
		expect(sessions).toEqual([expect.stringMatching(UUID), sessions[0]]);
	});
});

suite("localPaint", () => {
	it("decodes the generated image", async () => {
		const { seen, base, close } = await serve(() => ({
			status: 200,
			headers: {},
			body: JSON.stringify({ data: [{ b64_json: btoa("png-bytes") }] }),
		}));
		try {
			const painted = await localPaint(`${base}/v1`)("a cat");
			expect(painted.type).toBe("image/jpeg");
			expect(await painted.text()).toBe("png-bytes");
		} finally {
			close();
		}
		expect(seen.map((s) => [s.path, s.authorization])).toEqual([["/v1/images/generations", ""]]);
		expect(seen.map((s) => JSON.parse(s.body))).toEqual([
			{ model: "local", prompt: "a cat", response_format: "b64_json" },
		]);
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
		await expect(workersPaint(async () => ({}))("a cat")).rejects.toThrow(v.ValiError);
	});
});
