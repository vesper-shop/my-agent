import type {
	Api,
	AssistantMessage,
	Context,
	ImageContent,
	Model,
	ModelAuth,
	ProviderResponse,
	ProviderStreams,
	StreamOptions,
} from "@earendil-works/pi-ai";
import { stream, streamSimple } from "@earendil-works/pi-ai/api/openai-completions";
import { createModels, createProvider, type MutableModels } from "@earendil-works/pi-ai/models";
import { ofetch } from "ofetch";
import * as v from "valibot";
import type { Gateway } from "@my-agent/core";
import type { Said } from "@my-agent/join";

const SIGHT = 1024;
const LOOK =
	"用一两句中文客观描述这张图：画面里有什么、上面的文字、整体氛围。只描述，不评论，不猜拍摄者的心情。";

export interface ModelSetup {
	models: MutableModels;
	model: Model<Api>;
}

export interface Served {
	provider: string;
	model: string;
}

export type Serve = (served: Served) => Promise<void>;

const Routed = v.object({ "cf-aig-provider": v.string(), "cf-aig-model": v.string() });

function compatible(
	id: string,
	reasoning: boolean,
	auth: () => Promise<ModelAuth>,
	serve: Serve,
): ModelSetup {
	const openai: ProviderStreams = { stream, streamSimple };
	const observed = <O extends StreamOptions>(options: O | undefined) => ({
		...options,
		onResponse: async (response: ProviderResponse, model: Model<Api>) => {
			if (v.is(Routed, response.headers))
				await serve({
					provider: response.headers["cf-aig-provider"],
					model: response.headers["cf-aig-model"],
				});
			if (options && options.onResponse) await options.onResponse(response, model);
		},
	});
	const model: Model<"openai-completions"> = {
		id,
		name: id,
		api: "openai-completions",
		provider: "compatible",
		baseUrl: "",
		reasoning,
		input: ["text", "image"],
		cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 },
		contextWindow: 128_000,
		maxTokens: 8192,
		compat: {
			supportsDeveloperRole: false,
			supportsStore: false,
			maxTokensField: "max_tokens",
			thinkingFormat: "deepseek",
			sendSessionAffinityHeaders: true,
		},
	};
	const models = createModels();
	models.setProvider(
		createProvider({
			id: "compatible",
			baseUrl: "",
			auth: { apiKey: { name: "key", resolve: async () => ({ auth: await auth() }) } },
			models: [model],
			api: {
				stream: (model, context, options) => openai.stream(model, context, observed(options)),
				streamSimple: (model, context, options) =>
					openai.streamSimple(model, context, observed(options)),
			},
		}),
	);
	return { models, model };
}

export function gateway(
	{ url, token }: Gateway,
	route: "companion" | "look",
	serve: Serve,
): ModelSetup {
	return compatible(
		`dynamic/${route}`,
		true,
		async () => ({ apiKey: token, baseUrl: await url("compat") }),
		serve,
	);
}

export function openAiCompatible(baseUrl: string, serve: Serve): ModelSetup {
	return compatible("local", false, async () => ({ apiKey: "none", baseUrl }), serve);
}

export async function sight(
	images: Pick<VoidImagesBinding, "input">,
	image: Blob,
): Promise<ImageContent> {
	const seen = await images
		.input(image.stream())
		.transform({ width: SIGHT, height: SIGHT, fit: "scale-down" })
		.output({ format: "image/jpeg", background: "#ffffff" });
	return {
		type: "image",
		data: await new Response(await seen.image({ encoding: "base64" })).text(),
		mimeType: await seen.contentType(),
	};
}

export async function describe(setup: ModelSetup, image: ImageContent): Promise<string> {
	const answer = await setup.models.completeSimple(
		setup.model,
		{
			systemPrompt: LOOK,
			messages: [{ role: "user", content: [image], timestamp: Date.now() }],
		},
		{ sessionId: crypto.randomUUID() },
	);
	if (answer.stopReason === "error")
		throw new Error(`Image description failed: ${answer.errorMessage}`);
	return answer.content
		.flatMap((c) => (c.type === "text" ? [c.text] : []))
		.join("")
		.trim();
}

const RECORD_X = {
	name: "record_x",
	description: "Record the X (Twitter) username the applicant gave, so it can be checked.",
	parameters: {
		type: "object",
		properties: { handle: { type: "string", description: "The username, or their profile link" } },
		required: ["handle"],
	},
};
const Recorded = v.object({ handle: v.string() });

export async function converse(setup: ModelSetup, system: string, chat: string): Promise<Said> {
	const context: Context = {
		systemPrompt: system,
		messages: [{ role: "user", content: chat, timestamp: Date.now() }],
		tools: [RECORD_X],
	};
	const sessionId = crypto.randomUUID();
	const ask = async () => {
		const answer = await setup.models.completeSimple(setup.model, context, { sessionId });
		if (answer.stopReason === "error") throw new Error(`Join chat failed: ${answer.errorMessage}`);
		context.messages.push(answer);
		return answer;
	};
	const said = (answer: AssistantMessage) =>
		answer.content
			.flatMap((c) => (c.type === "text" ? [c.text] : []))
			.join("")
			.trim();
	const first = await ask();
	const call = first.content.find((c) => c.type === "toolCall" && c.name === RECORD_X.name);
	if (!call || call.type !== "toolCall") {
		if (!said(first)) throw new Error("Join chat said nothing");
		return { text: said(first), handle: null };
	}
	const handle = v.parse(Recorded, call.arguments).handle;
	if (said(first)) return { text: said(first), handle };
	context.messages.push({
		role: "toolResult",
		toolCallId: call.id,
		toolName: call.name,
		content: [{ type: "text", text: "recorded" }],
		isError: false,
		timestamp: Date.now(),
	});
	const second = await ask();
	if (!said(second)) throw new Error("Join chat said nothing");
	return { text: said(second), handle };
}

export type Paint = (prompt: string) => Promise<Blob>;

export const PAINTER = "@cf/black-forest-labs/flux-2-klein-4b";
const SIDE = "1024";

export interface Multipart {
	body: ReadableStream<Uint8Array>;
	contentType: string;
}

const jpeg = (base64: string) =>
	new Blob([Uint8Array.from(atob(base64), (c) => c.charCodeAt(0))], { type: "image/jpeg" });

const Painted = v.object({ image: v.string() });

export function workersPaint(run: (input: { multipart: Multipart }) => Promise<object>): Paint {
	return async (prompt) => {
		const form = new FormData();
		form.append("prompt", prompt);
		form.append("width", SIDE);
		form.append("height", SIDE);
		const request = new Response(form);
		const contentType = request.headers.get("content-type");
		if (request.body === null || contentType === null)
			throw new Error("Image request form did not serialize");
		const { image } = v.parse(
			Painted,
			await run({ multipart: { body: request.body, contentType } }),
		);
		return jpeg(image);
	};
}

const Generated = v.object({ data: v.tuple([v.object({ b64_json: v.string() })]) });

export function localPaint(baseUrl: string): Paint {
	return async (prompt) => {
		const { data } = v.parse(
			Generated,
			await ofetch(`${baseUrl}/images/generations`, {
				method: "POST",
				body: { model: "local", prompt, response_format: "b64_json" },
			}),
		);
		return jpeg(data[0].b64_json);
	};
}
