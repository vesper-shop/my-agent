import {
	defineExtension,
	defineTool,
	GenerationTask,
	hook,
	section,
} from "@earendil-works/pi-durable";
import { unsafe } from "@earendil-works/pi-schema";
import type { Persona } from "@my-agent/persona";
import { REACTIONS, type Reaction } from "@my-agent/channels";
import { tool, type Json, type Module, type Tool } from "@my-agent/core";
import * as v from "valibot";

const Payload = v.looseObject({});

const piTool = (tool: Tool) =>
	defineTool({
		name: tool.name,
		description: tool.description,
		parameters: unsafe<Json>({ ...tool.parameters }),
		execute: async (args) => ({
			output: [{ type: "text", text: await tool.execute(args) }],
			control: { terminate: tool.ends },
		}),
	});

export interface Gestures {
	react(reaction: Reaction, to: number): Promise<void>;
	unsend(): Promise<string>;
}

export function gesturesExtension(gestures: Gestures) {
	return defineExtension({
		name: "gestures",
		tools: [
			piTool(
				tool(
					"react",
					"React to a message with an emoji, the way a person taps a reaction: on its own when a reply would be too much, or alongside one.",
					v.object({
						reaction: v.picklist(REACTIONS),
						to: v.pipe(
							v.number(),
							v.integer(),
							v.description("The #n of the message you react to"),
						),
					}),
					async ({ reaction, to }) => {
						await gestures.react(reaction, to);
						return "reacted";
					},
				),
			),
			piTool(
				tool(
					"unsend",
					"Withdraw the message you sent last, within two minutes of sending it: when you said something wrong or regret it, the way a person now and then recalls a message. Send a corrected one after if you like.",
					v.object({}),
					() => gestures.unsend(),
				),
			),
		],
	});
}

export const failuresExtension = defineExtension({
	name: "failures",
	hooks: [
		hook(GenerationTask, {
			afterResponse(message) {
				if (message.stopReason === "error")
					console.error("Model request failed", message.model, message.errorMessage);
				if (message.stopReason === "length")
					console.error("Model answer cut off", message.model, message.usage.output);
			},
		}),
	],
});

export function moduleExtension(module: Module) {
	const { prompt } = module;
	return defineExtension({
		name: module.name,
		sections: prompt === null ? [] : [section(module.name, prompt, { tag: false })],
		tools: module.tools.map(piTool),
	});
}

export async function brief(persona: Persona, modules: Module[]) {
	const parts = [
		(await persona.turn()).dynamic,
		...modules.flatMap((m) => (m.brief === null ? [] : [m.brief()])),
	].filter((part) => part.length > 0);
	return `<state>\n${parts.join("\n\n")}\n</state>`;
}

export const UNSENT =
	"Your text was not sent: nobody sees plain text. If it was meant for them, say it with send; then end the turn with done.";

const Reminded = v.tuple([
	v.object({ model: v.tuple([v.object({ content: v.literal(UNSENT) })]) }),
]);

export function personaExtension(persona: Persona, settle: () => void) {
	return defineExtension({
		name: "persona",
		sections: [section("persona", async () => (await persona.turn()).stable, { tag: false })],
		tools: persona.tools.map(piTool),
		hooks: [
			hook(GenerationTask, {
				async beforeProviderRequest({ payload }) {
					const { policy } = await persona.turn();
					return {
						payload: {
							...v.parse(Payload, payload),
							temperature: policy.temperature,
							...(policy.reasoning === "none"
								? { thinking: { type: "disabled" } }
								: { thinking: { type: "enabled" }, reasoning_effort: policy.reasoning }),
						},
					};
				},
				async onYield(answer, api, context) {
					if (!answer.content.some((c) => c.type === "text" && c.text.trim())) return;
					const { items } = await api.entries({ order: "descending" }, 1, undefined, context);
					if (!v.is(Reminded, items)) return { kind: "continue", continue: UNSENT };
					console.warn("Turn ended in text again; it was not sent");
				},
				async afterRun() {
					await persona.observe({ kind: "rest" });
					settle();
				},
			}),
		],
	});
}
