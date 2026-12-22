import { BACKGROUND_CONTEXT } from "@earendil-works/chord/context";
import { createModels } from "@earendil-works/pi-ai/models";
import type { Context } from "@earendil-works/pi-ai";
import {
	fauxAssistantMessage,
	fauxProvider,
	fauxToolCall,
	type FauxResponseStep,
} from "@earendil-works/pi-ai/providers/faux";
import { createRegistry, Harness, MemoryStorage } from "@earendil-works/pi-durable";
import type { Reaction } from "@my-agent/channels";
import { createPersona } from "@my-agent/persona";
import { tool, type Module } from "@my-agent/core";
import * as v from "valibot";
import { describe, expect, it, vi } from "vite-plus/test";
import character from "#companion/character.md?raw";
import { openAiCompatible } from "#companion/models";
import {
	failuresExtension,
	gesturesExtension,
	moduleExtension,
	brief,
	personaExtension,
	UNSENT,
} from "#companion/pi";
import { chunk, serve } from "./serve";

const context = BACKGROUND_CONTEXT;

function memory(noted: string[]): Module {
	return {
		name: "memory",
		tools: [
			tool("add_memory", "note", v.object({ content: v.string() }), async ({ content }) => {
				noted.push(content);
				return "saved";
			}),
		],
		prompt: async () => "## 你给自己记的事\n- 明天问面试",
		brief: () => "## 想起来的事\n- 猫叫豆豆",
	};
}

describe("pi extensions", () => {
	it("turn", async () => {
		const faux = fauxProvider();
		const models = createModels();
		models.setProvider(faux.provider);
		const said: [string, number | null][] = [];
		const reactions: [Reaction, number][] = [];
		let unsent = 0;
		const noted: string[] = [];
		const prompts: string[] = [];
		const persona = createPersona({
			character,
			theirs: null,
			store: { load: async () => null, save: async () => {} },
			decide: null,
			say: async (m) => void said.push([m.text, m.to]),
			room: () => "chat",
			clock: Date.now,
			random: () => 0.5,
		});
		const registry = createRegistry();
		registry.install(personaExtension(persona, () => {}));
		registry.install(moduleExtension(memory(noted)));
		registry.install(
			gesturesExtension({
				react: async (r, to) => void reactions.push([r, to]),
				unsend: async () => `unsent ${++unsent}`,
			}),
		);
		faux.setResponses([
			(transcript) => {
				prompts.push(JSON.stringify(transcript.messages));
				return fauxAssistantMessage(
					[
						fauxToolCall("react", { reaction: "hug", to: 3 }),
						fauxToolCall("add_memory", { content: "对方在等面试结果" }),
						fauxToolCall("send", { text: "在呢。", to: 3 }),
						fauxToolCall("unsend", {}),
					],
					{ stopReason: "toolUse" },
				);
			},
			fauxAssistantMessage([fauxToolCall("done", {})], { stopReason: "toolUse" }),
		]);
		const harness = await Harness.open(
			new MemoryStorage(),
			{ models, registry, settings: { toolExecution: "sequential" } },
			context,
		);
		const model = faux.getModel();
		const root = await harness.root(context, {
			agent: { model: { provider: model.provider, modelId: model.id } },
		});
		const content = `${await brief(persona, [memory(noted)])}\n在吗`;
		const submission = await root.submit({ type: "input", content }, context);
		expect(await submission.wait(context)).toMatchObject({ status: "done" });
		await harness.close(context);

		expect(reactions).toEqual([["hug", 3]]);
		expect(noted).toEqual(["对方在等面试结果"]);
		expect(said).toEqual([["在呢", 3]]);
		expect(unsent).toBe(1);
		const [prompt = ""] = prompts;
		expect(prompt).toContain("柒夜");
		expect(prompt).toContain("明天问面试");
		expect(prompt).not.toContain("表情包");
		expect(prompt).toContain("## 对方");
		expect(prompt.indexOf("## 对方")).toBeGreaterThan(prompt.indexOf("明天问面试"));
		expect(prompt).toMatch(/"content":"<state>\\n[^"]*## 对方[^"]*猫叫豆豆\\n<\/state>\\n在吗"/);
	});

	it("narration", async () => {
		const faux = fauxProvider();
		const models = createModels();
		models.setProvider(faux.provider);
		const said: string[] = [];
		const reactions: [Reaction, number][] = [];
		const persona = createPersona({
			character,
			theirs: null,
			store: { load: async () => null, save: async () => {} },
			decide: null,
			say: async (m) => void said.push(m.text),
			room: () => "comment",
			clock: Date.now,
			random: () => 0.5,
		});
		const observe = vi.spyOn(persona, "observe");
		let settled = 0;
		const registry = createRegistry();
		registry.install(
			personaExtension(persona, () => {
				settled += 1;
			}),
		);
		registry.install(
			gesturesExtension({
				react: async (r, to) => void reactions.push([r, to]),
				unsend: async () => "unsent",
			}),
		);
		const last: string[] = [];
		const done = (transcript: Context) => {
			last.push(JSON.stringify(transcript.messages.at(-1)));
			return fauxAssistantMessage([fauxToolCall("done", {})], { stopReason: "toolUse" });
		};
		faux.setResponses([
			fauxAssistantMessage([fauxToolCall("react", { reaction: "like", to: 470 })], {
				stopReason: "toolUse",
			}),
			fauxAssistantMessage("Liked Hakadao's comment."),
			done,
		]);
		const harness = await Harness.open(new MemoryStorage(), { models, registry }, context);
		const model = faux.getModel();
		const root = await harness.root(context, {
			agent: { model: { provider: model.provider, modelId: model.id } },
		});
		const submission = await root.submit({ type: "input", content: "好吃看着" }, context);
		expect(await submission.wait(context)).toMatchObject({ status: "done" });
		await vi.waitFor(() => expect(settled).toBe(1));
		await harness.close(context);
		expect(reactions).toEqual([["like", 470]]);
		expect(said).toEqual([]);
		expect(last).toEqual([expect.stringContaining(UNSENT)]);
		expect(observe).toHaveBeenCalledWith({ kind: "rest" });
		expect(settled).toBe(1);
	});

	async function answer(...replies: FauxResponseStep[]) {
		const faux = fauxProvider();
		const models = createModels();
		models.setProvider(faux.provider);
		const said: [string, number | null][] = [];
		const persona = createPersona({
			character,
			theirs: null,
			store: { load: async () => null, save: async () => {} },
			decide: null,
			say: async (m) => void said.push([m.text, m.to]),
			room: () => "comment",
			clock: Date.now,
			random: () => 0.5,
		});
		let settled = 0;
		const registry = createRegistry();
		registry.install(
			personaExtension(persona, () => {
				settled += 1;
			}),
		);
		faux.setResponses(replies);
		const harness = await Harness.open(new MemoryStorage(), { models, registry }, context);
		const model = faux.getModel();
		const root = await harness.root(context, {
			agent: { model: { provider: model.provider, modelId: model.id } },
		});
		const submission = await root.submit({ type: "input", content: "[#538] 小辫子（？" }, context);
		expect(await submission.wait(context)).toMatchObject({ status: "done" });
		await vi.waitFor(() => expect(settled).toBe(1));
		await harness.close(context);
		return { said, settled, left: faux.getPendingResponseCount() };
	}

	it("a reply left in text goes back to be sent", async () => {
		const result = await answer(
			fauxAssistantMessage("辫子好看 ww"),
			fauxAssistantMessage([fauxToolCall("send", { text: "辫子好看 ww", to: 538 })], {
				stopReason: "toolUse",
			}),
			fauxAssistantMessage([fauxToolCall("done", {})], { stopReason: "toolUse" }),
		);
		expect(result).toEqual({ said: [["辫子好看 ww", 538]], settled: 1, left: 0 });
	});

	it("text goes back only once", async () => {
		const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
		const result = await answer(fauxAssistantMessage("嗯"), fauxAssistantMessage("嗯嗯"));
		expect(result).toEqual({ said: [], settled: 1, left: 0 });
		expect(warn).toHaveBeenCalledWith("Turn ended in text again; it was not sent");
		warn.mockRestore();
	});

	it("an empty answer ends the run", async () => {
		const result = await answer(fauxAssistantMessage(""));
		expect(result).toEqual({ said: [], settled: 1, left: 0 });
	});

	async function sleep(at: number) {
		const faux = fauxProvider();
		const models = createModels();
		models.setProvider(faux.provider);
		const persona = createPersona({
			character,
			theirs: null,
			store: { load: async () => null, save: async () => {} },
			decide: null,
			say: async () => {},
			room: () => "chat",
			clock: () => at,
			random: () => 0.5,
		});
		const registry = createRegistry();
		registry.install(personaExtension(persona, () => {}));
		let asked = 0;
		const zzz = () => {
			asked += 1;
			return fauxAssistantMessage([fauxToolCall("zzz", { hours: 1 })], { stopReason: "toolUse" });
		};
		faux.setResponses([zzz, zzz, fauxAssistantMessage("")]);
		const harness = await Harness.open(
			new MemoryStorage(),
			{ models, registry, settings: { toolExecution: "sequential" } },
			context,
		);
		const model = faux.getModel();
		const root = await harness.root(context, {
			agent: { model: { provider: model.provider, modelId: model.id } },
		});
		const submission = await root.submit({ type: "input", content: "（收到一封邮件）" }, context);
		expect(await submission.wait(context)).toMatchObject({ status: "done" });
		await harness.close(context);
		return asked;
	}

	it("sleep ends the run", async () => {
		expect(await sleep(Date.UTC(2026, 11, 7, 18))).toBe(1);
	});

	it("zzz while awake does not end the run", async () => {
		expect(await sleep(Date.UTC(2026, 11, 7, 7))).toBe(2);
	});

	it("turn cap", async () => {
		const faux = fauxProvider();
		const models = createModels();
		models.setProvider(faux.provider);
		const noted: string[] = [];
		const registry = createRegistry();
		registry.install(moduleExtension(memory(noted)));
		const loop = () =>
			fauxAssistantMessage([fauxToolCall("add_memory", { content: "again" })], {
				stopReason: "toolUse",
			});
		faux.setResponses(Array.from({ length: 10 }, () => loop));
		const harness = await Harness.open(new MemoryStorage(), { models, registry }, context);
		const model = faux.getModel();
		const root = await harness.root(context, {
			agent: { model: { provider: model.provider, modelId: model.id } },
		});
		await root.configure({ maxTurns: 3 }, context);
		expect((await root.agent(context)).maxTurns).toBe(3);
		const submission = await root.submit({ type: "input", content: "在吗" }, context);
		expect(await submission.wait(context)).toMatchObject({
			status: "unanswered",
			reason: "turn_limit",
		});
		await harness.close(context);
		expect(noted).toHaveLength(3);
	});

	it("thinking", async () => {
		let fail = false;
		let cut = false;
		const { seen, base, close } = await serve(() =>
			fail
				? { status: 400, headers: {}, body: JSON.stringify({ error: { message: "too long" } }) }
				: cut
					? {
							status: 200,
							headers: {},
							body: `${chunk({ role: "assistant", content: "嗯" }, "length")}data: [DONE]\n\n`,
						}
					: {
							status: 200,
							headers: {},
							body: `${chunk({ role: "assistant", reasoning_content: "想想" }, null)}${chunk({ tool_calls: [{ index: 0, id: "call_done", type: "function", function: { name: "done", arguments: "{}" } }] }, "tool_calls")}data: [DONE]\n\n`,
						},
		);
		const errors = vi.spyOn(console, "error").mockImplementation(() => {});
		const settled: boolean[] = [];
		let now = Date.parse("2026-12-13T15:00:00+08:00");
		const persona = createPersona({
			character,
			theirs: null,
			store: { load: async () => null, save: async () => {} },
			decide: null,
			say: async () => {},
			room: () => "chat",
			clock: () => now,
			random: () => 0.5,
		});
		const registry = createRegistry();
		registry.install(personaExtension(persona, () => void settled.push(true)));
		registry.install(failuresExtension);
		registry.install(moduleExtension({ name: "bare", tools: [], prompt: null, brief: null }));
		const { models, model } = openAiCompatible(`${base}/v1`, async () => {});
		const harness = await Harness.open(new MemoryStorage(), { models, registry }, context);
		const root = await harness.root(context, {
			agent: { model: { provider: model.provider, modelId: model.id } },
		});
		const ask = async () =>
			(await root.submit({ type: "input", content: "在吗" }, context)).wait(context);
		const body = (i: number) => {
			const request = seen[i];
			if (!request) throw new Error(`No request ${i}`);
			return JSON.parse(request.body);
		};
		try {
			const awake = (await persona.turn()).policy;
			expect(awake.reasoning).not.toBe("none");
			expect(await ask()).toMatchObject({ status: "done" });
			expect(body(0)).toMatchObject({
				temperature: awake.temperature,
				thinking: { type: "enabled" },
				reasoning_effort: awake.reasoning,
				max_tokens: model.maxTokens,
			});

			now = Date.parse("2026-12-14T04:00:00+08:00");
			const asleep = (await persona.turn()).policy;
			expect(asleep.reasoning).toBe("none");
			expect(await ask()).toMatchObject({ status: "done" });
			expect(body(1)).toMatchObject({
				thinking: { type: "disabled" },
				max_tokens: model.maxTokens,
			});
			expect(body(1)).not.toHaveProperty("reasoning_effort");

			cut = true;
			await ask();
			fail = true;
			expect(await ask()).toMatchObject({ reason: "model_error" });
		} finally {
			await harness.close(context);
			close();
		}
		expect(new Set(seen.map((s) => s.session))).toEqual(
			new Set([expect.stringMatching(/^[0-9a-f-]{36}$/)]),
		);
		expect(settled.length).toBeGreaterThan(0);
		expect(errors).toHaveBeenCalledWith(
			"Model request failed",
			"local",
			expect.stringContaining("too long"),
		);
		expect(errors).toHaveBeenCalledWith("Model answer cut off", "local", expect.any(Number));
		errors.mockRestore();
	});
});
