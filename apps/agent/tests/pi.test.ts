import { BACKGROUND_CONTEXT } from "@earendil-works/chord/context";
import { createModels } from "@earendil-works/pi-ai/models";
import {
	fauxAssistantMessage,
	fauxProvider,
	fauxToolCall,
} from "@earendil-works/pi-ai/providers/faux";
import { createRegistry, Harness, MemoryStorage } from "@earendil-works/pi-durable";
import type { Reaction } from "@my-agent/channels";
import { createEvents } from "@my-agent/events";
import { createPersona } from "@my-agent/persona";
import { tool, type Module } from "@my-agent/core";
import { nodeSql } from "@my-agent/core/testing";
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
		registry.install(
			personaExtension(persona, { replying: () => true, answer: () => null, settle: () => {} }),
		);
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
			fauxAssistantMessage(""),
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

	it.each([
		[true, [["你好。这么晚还没睡？", 5]]],
		[false, []],
	])("unsent text when she should speak %s", async (speak, expected) => {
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
			room: () => "chat",
			clock: Date.now,
			random: () => 0.5,
		});
		const registry = createRegistry();
		const events = createEvents({
			sql: nodeSql(),
			timezone: "Asia/Shanghai",
			theirs: "Asia/Shanghai",
		});
		events.push({
			chat: null,
			id: "e:1",
			text: "你好",
			at: Date.now(),
			ref: 5,
			user: true,
			quiet: !speak,
		});
		events.done(["e:1"], true);
		registry.install(personaExtension(persona, events));
		faux.setResponses([fauxAssistantMessage("你好。这么晚还没睡？")]);
		const harness = await Harness.open(new MemoryStorage(), { models, registry }, context);
		const model = faux.getModel();
		const root = await harness.root(context, {
			agent: { model: { provider: model.provider, modelId: model.id } },
		});
		const submission = await root.submit({ type: "input", content: "你好" }, context);
		expect(await submission.wait(context)).toMatchObject({ status: "done" });
		await harness.close(context);
		expect(said).toEqual(expected);
		expect(events.replying()).toBe(false);
	});

	it("a message arriving mid-run does not send her closing note", async () => {
		const faux = fauxProvider();
		const models = createModels();
		models.setProvider(faux.provider);
		const said: string[] = [];
		const events = createEvents({
			sql: nodeSql(),
			timezone: "Asia/Shanghai",
			theirs: "Asia/Shanghai",
		});
		const persona = createPersona({
			character,
			theirs: null,
			store: { load: async () => null, save: async () => {} },
			decide: null,
			say: async (m) => {
				said.push(m.text);
				await persona.observe({ kind: "user", text: "不用收拾" });
			},
			room: () => "comment",
			clock: Date.now,
			random: () => 0.5,
		});
		events.push({
			chat: null,
			id: "e:1",
			text: "复联五毁灭日",
			at: Date.now(),
			ref: 6,
			user: true,
			quiet: false,
		});
		events.done(["e:1"], true);
		const registry = createRegistry();
		registry.install(personaExtension(persona, events));
		faux.setResponses([
			fauxAssistantMessage([fauxToolCall("send", { text: "无字幕都能看，真猛", to: 6 })], {
				stopReason: "toolUse",
			}),
			fauxAssistantMessage("Commented on his reply."),
		]);
		const harness = await Harness.open(new MemoryStorage(), { models, registry }, context);
		const model = faux.getModel();
		const root = await harness.root(context, {
			agent: { model: { provider: model.provider, modelId: model.id } },
		});
		const submission = await root.submit({ type: "input", content: "复联五毁灭日" }, context);
		expect(await submission.wait(context)).toMatchObject({ status: "done" });
		await harness.close(context);
		expect(said).toEqual(["无字幕都能看，真猛"]);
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
		registry.install(
			personaExtension(persona, { replying: () => false, answer: () => null, settle: () => {} }),
		);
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

	it("refused text continues the run", async () => {
		const faux = fauxProvider();
		const models = createModels();
		models.setProvider(faux.provider);
		const said: string[] = [];
		const persona = createPersona({
			character,
			theirs: null,
			store: { load: async () => null, save: async () => {} },
			decide: null,
			say: async (m) => void said.push(m.text),
			room: () => "chat",
			clock: Date.now,
			random: () => 0.5,
		});
		const registry = createRegistry();
		const events = createEvents({
			sql: nodeSql(),
			timezone: "Asia/Shanghai",
			theirs: "Asia/Shanghai",
		});
		events.push({
			chat: null,
			id: "e:1",
			text: "你好",
			at: Date.now(),
			ref: 1,
			user: true,
			quiet: false,
		});
		events.done(["e:1"], true);
		registry.install(personaExtension(persona, events));
		const told: string[] = [];
		faux.setResponses([
			fauxAssistantMessage("好".repeat(200)),
			(transcript) => {
				told.push(JSON.stringify(transcript.messages.at(-1)));
				return fauxAssistantMessage([fauxToolCall("send", { text: "在呢", to: 1 })], {
					stopReason: "toolUse",
				});
			},
			fauxAssistantMessage(""),
		]);
		const harness = await Harness.open(new MemoryStorage(), { models, registry }, context);
		const model = faux.getModel();
		const root = await harness.root(context, {
			agent: { model: { provider: model.provider, modelId: model.id } },
		});
		const submission = await root.submit({ type: "input", content: "你好" }, context);
		expect(await submission.wait(context)).toMatchObject({ status: "done" });
		await harness.close(context);
		expect(told[0]).toContain("not sent");
		expect(said).toEqual(["在呢"]);
		expect(events.replying()).toBe(false);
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
		const { seen, base, close } = await serve(() =>
			fail
				? { status: 400, headers: {}, body: JSON.stringify({ error: { message: "too long" } }) }
				: {
						status: 200,
						headers: {},
						body: `${chunk({ role: "assistant", reasoning_content: "想想" }, null)}${chunk({ content: "嗯" }, "stop")}data: [DONE]\n\n`,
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
		registry.install(
			personaExtension(persona, {
				replying: () => false,
				answer: () => null,
				settle: () => void settled.push(true),
			}),
		);
		registry.install(failuresExtension);
		registry.install(moduleExtension({ name: "bare", tools: [], prompt: null, brief: null }));
		const { models, model } = openAiCompatible(`${base}/v1`, async () => {});
		const harness = await Harness.open(new MemoryStorage(), { models, registry }, context);
		const root = await harness.root(context, {
			agent: { model: { provider: model.provider, modelId: model.id } },
		});
		const ask = async () =>
			(await root.submit({ type: "input", content: "在吗" }, context)).wait(context);
		const body = (i: number) => JSON.parse(seen[i]?.body ?? "{}");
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

			fail = true;
			expect(await ask()).toMatchObject({ reason: "model_error" });
		} finally {
			await harness.close(context);
			close();
		}
		expect(settled.length).toBeGreaterThan(0);
		expect(errors).toHaveBeenCalledWith(
			"Model request failed",
			"local",
			expect.stringContaining("too long"),
		);
		errors.mockRestore();
	});
});
