import { DurableObject } from "cloudflare:workers";
import { createRegistry, Harness } from "@earendil-works/pi-durable";
import { BACKGROUND_CONTEXT } from "@earendil-works/chord/context";
import { PiHarness, ROOT_SESSION } from "agents/harness/pi";
import { webFetchTool } from "agents/webfetch/pi";
import { webSearchTool } from "agents/websearch/pi";
import {
	Lifecycle,
	LifecycleCapability,
	type LifecycleJobContext,
	type LifecycleJobOutcome,
} from "agents/lifecycle";
import { defineDurableObject } from "void/durable";
import type { CloudBindings } from "void/handler";
import { env } from "void/env";
import {
	InboundJoin,
	InboundMember,
	InboundMessage,
	type ChannelName,
	type InboundText,
} from "@my-agent/channels";
import { createXApi, createXSession, XState } from "@my-agent/x";
import { createSocial, type Place } from "@my-agent/social";
import { createConversation } from "@my-agent/conversation";
import { createEvents } from "@my-agent/events";
import { jev } from "@my-agent/decide";
import { createMemory, createNowledge } from "@my-agent/memory";
import { HOUR, MINUTE, zone } from "@my-agent/core";
import { createPersona, type Room, type Snapshot } from "@my-agent/persona";
import { createRice, report, type Gateway } from "@my-agent/rice";
import { createStickers, StickerState } from "@my-agent/stickers";
import { createDraw } from "@my-agent/draw";
import { createJoin } from "@my-agent/join";
import { createJournal } from "@my-agent/journal";
import { createVesper } from "@my-agent/vesper";
import { createLife } from "@my-agent/life";
import { createPlans } from "@my-agent/plans";
import { createTriage, Mail, type Delivered } from "@my-agent/triage";
import { createWorld, createX, daily, retell, statusLinks } from "@my-agent/world";
import * as v from "valibot";
import { channel, telegram, telegramChannel } from "#channels";
import character from "#companion/character.md?raw";
import follow from "#companion/follow.json";
import people from "#companion/people.json";
import socialConfig from "#companion/social.json";
import { markdown } from "#companion/markdown";
import { migrated } from "#companion/migrate";
import {
	converse,
	describe,
	sight,
	gateway,
	localPaint,
	openAiCompatible,
	PAINTER,
	workersPaint,
	type Serve,
} from "#companion/models";
import {
	brief,
	failuresExtension,
	gesturesExtension,
	moduleExtension,
	personaExtension,
} from "#companion/pi";
import { createIntake, Heard } from "#companion/intake";
import { createRhythm } from "#companion/rhythm";
import {
	appetite,
	paper,
	share,
	timeline,
	type Arrive,
	type Feed,
	type Memo,
} from "#companion/sources";

const TURN_DELAY_MS = 1500;
const BUSY_RETRY_MS = 5000;
const RECENT_LIMIT = 20;
const ENGAGED_MS = 5 * 60_000;
const MAX_TURNS = 24;
const MAX_LINKS = 2;
const COMPACTION = { reserveTokens: 80_000, backgroundTokens: 16_000, keepRecentTokens: 12_000 };

const Weigh = v.object({ said: v.string() });
const Vet = v.object({ user: v.string(), handle: v.string(), look: v.number() });
const Knock = v.object({ user: v.string(), text: v.string() });
const Seen = v.object({ provider: v.string(), model: v.string(), at: v.number() });
const NO_DOOR = "这个账号没有要审核的频道。";
const ATTEMPTS = 3;
const STANDING = ["heartbeat", "night", "plan", "expire"];
const LOOKS = 4;
const AGAIN_MS = 15_000;
const Text = v.nullish(v.string(), null);
const Count = v.nullish(v.number(), null);
const Flag = v.nullish(v.boolean(), null);

class Source extends LifecycleCapability {
	private readonly feed: Feed;

	constructor(feed: Feed) {
		if (feed.name === null) super(feed.kind);
		else super(feed.kind, feed.name);
		this.feed = feed;
	}

	async tick(now: number) {
		const { jobs } = this.lifecycle;
		if (jobs.get("read") || !(await this.feed.due(now, this.memo()))) return;
		await jobs.push({ id: "read", fn: "read", time: now });
	}

	onJob() {
		return this.feed.read(this.memo());
	}

	onJobError({ job }: LifecycleJobContext, error: unknown) {
		console.error(`${this.capabilityId} ${job.fn} failed`, error);
	}

	private memo(): Memo {
		const { storage } = this.lifecycle;
		const key = (name: string) => `${this.capabilityId}:${name}`;
		return {
			text: async (name) => v.parse(Text, await storage.get(key(name))),
			number: async (name) => v.parse(Count, await storage.get(key(name))),
			flag: async (name) => v.parse(Flag, await storage.get(key(name))),
			put: (name, value) => storage.put(key(name), value),
		};
	}
}

class CompanionObject extends DurableObject<CloudBindings> {
	private readonly sql = migrated(this.ctx.storage);
	private readonly aig: Gateway = {
		url: (provider) => this.env.AI.gateway("default").getUrl(provider),
		token: env.CF_AIG_TOKEN,
	};
	private readonly serve =
		(route: "companion" | "look"): Serve =>
		async (served) => {
			await this.ctx.storage.put(`served:${route}`, { ...served, at: Date.now() });
		};
	private readonly setup = env.MODEL_API_BASE
		? openAiCompatible(env.MODEL_API_BASE, this.serve("companion"))
		: gateway(this.aig, "companion", this.serve("companion"));
	private readonly eyes = env.MODEL_API_BASE
		? this.setup
		: gateway(this.aig, "look", this.serve("look"));
	private readonly decide = env.MODEL_API_BASE
		? null
		: jev((model, inputs, options) => this.env.AI.run(model, inputs, options), "default");
	private readonly stickers = createStickers({
		random: Math.random,
		decide: this.decide,
		store: {
			load: () => v.parse(v.nullish(StickerState, null), this.ctx.storage.kv.get("stickers")),
			save: (state) => this.ctx.storage.kv.put("stickers", state),
		},
		seen: {
			get: (key) => v.parse(Text, this.ctx.storage.kv.get(`sticker:${key}`)),
			put: (key, text) => this.ctx.storage.kv.put(`sticker:${key}`, text),
		},
	});
	private readonly triage = createTriage({
		decide: this.decide,
		sql: this.sql,
		markdown: (html) => markdown((file) => this.env.AI.toMarkdown(file), html),
	});
	private readonly person = Object.entries(people).find(
		([principal]) => principal === this.ctx.id.name,
	);
	private readonly persona = createPersona({
		character,
		theirs: this.person ? this.person[1].timezone : null,
		store: {
			load: async () => {
				const stored = await this.ctx.storage.get<Snapshot>("persona");
				return stored === undefined ? null : stored;
			},
			save: (snapshot) => this.ctx.storage.put("persona", snapshot),
		},
		say: async (utterance) => {
			const sticker =
				this.room(utterance.to) === "chat"
					? await this.stickers.pick(utterance.text, this.recent())
					: null;
			await this.conversation.say(utterance);
			if (sticker) await this.conversation.sticker(sticker.url, sticker.text, utterance.to);
		},
		room: (to) => this.room(to),
		decide: this.decide,
		clock: Date.now,
		random: Math.random,
	});
	private readonly timezone = this.persona.character.timezone;
	private readonly memory = createMemory({
		sql: this.sql,
		nowledge: createNowledge({
			url: env.NMEM_API_URL,
			apiKey: env.NMEM_API_KEY,
			space: env.NMEM_SPACE,
			source: "my-agent",
		}),
		clock: Date.now,
		timezone: this.timezone,
		source: `my-agent-${this.ctx.id.toString()}`,
		decide: this.decide,
	});
	private readonly events = createEvents({
		sql: this.sql,
		timezone: this.timezone,
		theirs: this.persona.theirs,
	});
	private readonly arrive: Arrive = async (notices) => {
		for (const notice of notices)
			this.events.push({ ...notice, chat: null, ref: null, user: false });
		if (notices.length) await this.wake(0);
	};
	private readonly plans = createPlans({
		sql: this.sql,
		clock: Date.now,
		timezone: this.timezone,
		theirs: this.persona.theirs,
		decide: this.decide,
		wake: (at) => this.plan(at),
	});
	private readonly life = createLife({
		sql: this.sql,
		clock: Date.now,
		timezone: this.timezone,
		random: Math.random,
	});
	private readonly draw = createDraw({
		sql: this.sql,
		clock: Date.now,
		timezone: this.timezone,
		generate: env.MODEL_API_BASE
			? localPaint(env.MODEL_API_BASE)
			: workersPaint((input) => this.env.AI.run(PAINTER, input)),
		show: (image, text, to) => this.conversation.photo(image, text, to),
		here: (to) => this.room(to) === "chat",
	});
	private readonly journal = env.VESPER_TOKEN
		? createJournal({
				vesper: createVesper({ base: env.VESPER_API_BASE, token: env.VESPER_TOKEN }),
				clock: Date.now,
				timezone: this.persona.theirs,
				alone: () => this.place() === "direct",
			})
		: null;
	private readonly conversation = createConversation({
		sql: this.sql,
		channel,
		log: (message) => this.memory.log(message),
		clock: Date.now,
		wait: env.REPLY_PACING ? (ms) => scheduler.wait(ms) : null,
	});
	private readonly x = createX();
	private readonly handles = Object.entries(follow).flatMap(([principal, handles]) =>
		principal === this.ctx.id.name ? handles : [],
	);
	private readonly xHandle = Object.entries(socialConfig.x).find(
		([principal]) => principal === this.ctx.id.name,
	);
	private readonly xSession =
		env.X_CLIENT_ID && env.X_CLIENT_SECRET && this.xHandle
			? createXSession({
					client: { id: env.X_CLIENT_ID, secret: env.X_CLIENT_SECRET },
					handle: this.xHandle[1],
					load: () => v.parse(v.nullish(XState, null), this.ctx.storage.kv.get("x")),
					save: (state) => this.ctx.storage.kv.put("x", state),
					clock: Date.now,
				})
			: null;
	private readonly channelName = Object.entries(socialConfig.channel).find(
		([principal]) => principal === this.ctx.id.name,
	);
	private readonly social = createSocial({
		sql: this.sql,
		self: this.persona.character.name,
		decide: this.decide,
		answering: () => this.events.answering(),
		them: () => this.memory.them(),
		clock: Date.now,
		timezone: this.timezone,
		x:
			this.xSession && this.xHandle
				? { api: createXApi(this.xSession), handle: this.xHandle[1] }
				: null,
		channel: this.channelName ? telegramChannel(this.channelName[1]) : null,
		place: () => this.place(),
		picture: (id) => this.draw.picture(id),
	});
	private readonly join = this.person && this.channelName ? this.doorman(this.person[1].x) : null;
	private readonly world = createWorld({
		x: this.x,
		handles: this.handles,
		random: Math.random,
		clock: Date.now,
	});
	private readonly meters = env.MODEL_API_BASE
		? []
		: createRice({
				gateway: this.aig,
				analytics: this.env.ANALYTICS_SQL,
				clock: Date.now,
			});
	private readonly sources = [
		share({
			open: () => this.social.open(),
			recent: () => this.social.recent(),
			awake: async () => !this.life.away() && (await this.persona.awake()),
			arrive: this.arrive,
			timezone: this.timezone,
		}),
		paper({
			daily,
			curious: async () => !this.life.away() && (await this.persona.browse()),
			pick: (stories) => this.triage.news(stories, this.recent()),
			arrive: this.arrive,
			timezone: this.timezone,
		}),
		...(this.handles.length
			? [
					timeline({
						x: this.x,
						handles: this.handles,
						curious: async () => !this.life.away() && (await this.persona.browse()),
						pick: (posts) => this.triage.posts(posts, this.recent()),
						arrive: this.arrive,
					}),
				]
			: []),
		...this.meters.map((meter) => appetite(meter, this.arrive, zone(this.timezone).stamp)),
	].map((feed) => new Source(feed));
	private readonly modules = [
		this.memory,
		this.plans,
		this.life,
		this.draw,
		this.world,
		this.social,
		...(this.journal ? [this.journal] : []),
	];
	private readonly registry = createRegistry();
	readonly harness = new PiHarness({
		harness: ({ storage, context, instrument }) => {
			this.registry.install(personaExtension(this.persona, () => this.events.settle()));
			this.registry.install(failuresExtension);
			for (const module of this.modules) this.registry.install(moduleExtension(module));
			this.registry.install(
				gesturesExtension({
					react: (reaction, to) => this.conversation.react(reaction, to),
					unsend: () => this.conversation.unsend(),
				}),
			);
			this.registry.install({
				name: "web",
				tools: [webSearchTool({ binding: this.env.AI }), webFetchTool({ binding: this.env.AI })],
			});
			return Harness.open(
				storage,
				instrument({
					models: this.setup.models,
					registry: this.registry,
					settings: {
						toolExecution: "sequential",
						steeringMode: "all",
						followUpMode: "all",
						compaction: COMPACTION,
					},
				}),
				context,
			);
		},
		defaults: { model: this.setup.model, thinkingLevel: "off", maxTurns: MAX_TURNS },
	});
	readonly lifecycle = this.sources.reduce(
		(lifecycle, source) => lifecycle.use(source),
		Lifecycle.install(this).use(this.harness),
	);
	private readonly intake = createIntake({
		conversation: this.conversation,
		events: this.events,
		persona: this.persona,
		recent: () => this.recent(),
		look: (name, ref) => this.look(name, ref),
		sticker: (name, ref, key) => this.stickers.recognize(key, () => this.look(name, ref)),
		links: (text) =>
			Promise.all(
				statusLinks(text)
					.slice(0, MAX_LINKS)
					.map(async ({ handle, id }) => retell(await this.x.status(handle, id))),
			),
		delay: () => this.life.delay(this.memory.spoke(Date.now() - ENGAGED_MS)),
		wake: (delay) => this.wake(delay),
		tick: () => this.tick(),
		mine: (origin) => this.social.mine(origin),
		weigh: async (id, said) => {
			await this.lifecycle.jobs.push({
				id: `weigh:${id}`,
				fn: "weigh",
				time: Date.now(),
				payload: { said },
			});
		},
		perceive: async (id, heard) => {
			await this.lifecycle.jobs.push({
				id: `perceive:${id}`,
				fn: "perceive",
				time: Date.now(),
				payload: heard,
			});
		},
	});
	private readonly rhythm = createRhythm({
		persona: this.persona,
		memory: this.memory,
		plans: this.plans,
		life: this.life,
		arrive: this.arrive,
		tick: () => this.tick(),
		resume: () => this.resume(),
	});
	async onStart() {
		const { model } = this.setup;
		const root = await this.harness.conversation(ROOT_SESSION);
		await root.configure(
			{
				model: { provider: model.provider, modelId: model.id },
				thinkingLevel: "off",
				maxTurns: MAX_TURNS,
			},
			BACKGROUND_CONTEXT,
		);
		for (const job of this.rhythm.arm(Date.now()))
			if (!this.lifecycle.jobs.get(job.id)) await this.lifecycle.jobs.push(job);
		if (this.join && !this.lifecycle.jobs.get("expire"))
			await this.lifecycle.jobs.push({ id: "expire", fn: "expire", time: Date.now() });
	}

	async xLogin(redirect: string) {
		if (!this.xSession) return "这个账号没有配置 X。";
		return this.xSession.begin(redirect, `${this.ctx.id.name}.${crypto.randomUUID()}`);
	}

	async xCallback(redirect: string, state: string, code: string) {
		if (!this.xSession) throw new Error("X is not configured for this principal");
		return this.xSession.finish(redirect, state, code);
	}

	async members(query: string) {
		return this.join ? this.join.list(query) : NO_DOOR;
	}

	async approve(user: string) {
		return this.join ? this.join.approve(user) : NO_DOOR;
	}

	async decline(user: string) {
		return this.join ? this.join.decline(user) : NO_DOOR;
	}

	async remove(user: string) {
		return this.join ? this.join.remove(user) : NO_DOOR;
	}

	async status() {
		const awake = await this.persona.awake();
		const busy = await this.harness.session().busy();
		const jobs = this.lifecycle.jobs.list().toSorted((a, b) => a.time - b.time);
		const next = jobs.at(0);
		const { stamp } = zone(this.persona.theirs);
		const served = async (name: string, route: "companion" | "look") => {
			const seen = await this.ctx.storage.get(`served:${route}`);
			return v.is(Seen, seen)
				? [`${name}：${seen.provider} 的 ${seen.model}（${stamp(seen.at)}）`]
				: [];
		};
		const left = await report(this.meters, stamp);
		return [
			...(await served("聊天", "companion")),
			...(await served("看图", "look")),
			`状态：${awake ? "醒着" : "睡着"}${busy ? "，正在回复" : ""}`,
			`待办任务：${jobs.length}${next ? `，下一个 ${next.fn} 于 ${stamp(next.time)}` : ""}`,
			...(left.length ? ["套餐余量：", ...left.map((line) => `- ${line}`)] : []),
		].join("\n");
	}

	async admit(event: InboundJoin | InboundMember) {
		await this.lifecycle.jobs.push({
			id: `${event.kind}:${event.eventId}`,
			fn: event.kind,
			time: Date.now(),
			payload: event,
		});
	}

	async knock(message: InboundText) {
		await this.lifecycle.jobs.push({
			id: `knock:${message.eventId}`,
			fn: "knock",
			time: Date.now(),
			payload: { user: message.senderId, text: message.text },
		});
	}

	async receive(message: InboundMessage) {
		await this.lifecycle.jobs.push({
			id: `read:${message.channel}:${message.eventId}`,
			fn: "read",
			time: Date.now(),
			payload: message,
		});
	}

	async mail(mail: Delivered) {
		await this.lifecycle.jobs.push({
			id: `mail:${mail.at}`,
			fn: "mail",
			time: Date.now(),
			payload: mail,
		});
	}

	async onJob({ job, attempt }: LifecycleJobContext) {
		try {
			return await this.run(job);
		} catch (error) {
			if (attempt < ATTEMPTS && job.fn !== "vet") throw error;
			console.error(`Job ${job.fn} failed`, error);
			return this.failed(job);
		}
	}

	private async run(job: LifecycleJobContext["job"]) {
		if (job.fn === "read") return this.intake.read(v.parse(InboundMessage, job.payload), true);
		if (job.fn === "perceive") return this.intake.perceive(v.parse(Heard, job.payload));
		if (job.fn === "turn") return this.turn();
		if (job.fn === "weigh") return this.weigh(v.parse(Weigh, job.payload).said);
		if (job.fn === "heartbeat") return this.rhythm.heartbeat();
		if (job.fn === "night") return this.rhythm.night();
		if (job.fn === "plan") return this.rhythm.plan();
		if (job.fn === "mail") return this.triageMail(v.parse(Mail, job.payload));
		if (job.fn === "join") {
			const { senderId, chatId, name } = v.parse(InboundJoin, job.payload);
			return this.door().request({ user: senderId, chat: chatId, name });
		}
		if (job.fn === "knock") {
			const { user, text } = v.parse(Knock, job.payload);
			return this.door().reply(user, text);
		}
		if (job.fn === "vet") {
			const { user, handle, look } = v.parse(Vet, job.payload);
			return this.door().check(user, handle, look === LOOKS);
		}
		if (job.fn === "member") {
			const { senderId, inside } = v.parse(InboundMember, job.payload);
			return this.door().changed(senderId, inside);
		}
		if (job.fn === "expire") {
			await this.door().expire();
			return { rescheduleAt: Date.now() + HOUR };
		}
		throw new Error(`Unknown job ${job.fn}`);
	}

	private async failed(job: LifecycleJobContext["job"]) {
		const now = Date.now();
		if (job.fn === "turn") return { rescheduleAt: now + AGAIN_MS };
		if (STANDING.includes(job.fn)) return { rescheduleAt: now + MINUTE };
		if (job.fn === "mail" && now - v.parse(Mail, job.payload).at < HOUR)
			return { rescheduleAt: now + MINUTE };
		if (job.fn === "read") await this.intake.read(v.parse(InboundMessage, job.payload), false);
		if (job.fn === "perceive") await this.intake.missed(v.parse(Heard, job.payload));
		if (job.fn === "join") await this.door().failed(v.parse(InboundJoin, job.payload).senderId);
		if (job.fn === "knock") await this.door().failed(v.parse(Knock, job.payload).user);
		if (job.fn === "vet") {
			const { user, handle, look } = v.parse(Vet, job.payload);
			if (look === LOOKS) await this.door().failed(user);
			else await this.vet(user, handle, look + 1, AGAIN_MS);
		}
	}

	private async vet(user: string, handle: string, look: number, delay: number) {
		await this.lifecycle.jobs.push({
			id: `vet:${user}`,
			fn: "vet",
			time: Date.now() + delay,
			payload: { user, handle, look },
		});
	}

	private doorman(owner: string) {
		return createJoin({
			sql: this.sql,
			self: { name: this.persona.character.name, voice: this.persona.character.voice },
			talk: (system, chat) => converse(this.setup, system, chat),
			send: async (user, text) => {
				await telegram().send({ chatId: user, topic: null, post: null }, text, null);
			},
			approve: (chat, user) => telegram().approve(chat, user),
			decline: (chat, user) => telegram().decline(chat, user),
			remove: (chat, user) => telegram().remove(chat, user),
			account: (handle) => this.x.account(owner, handle),
			decide: this.decide,
			vet: (user, handle) => this.vet(user, handle, 1, 0),
			tell: (notice) => this.arrive([notice]),
			clock: Date.now,
		});
	}

	private door() {
		if (!this.join) throw new Error("No channel to review joins for");
		return this.join;
	}

	private room(to: number | null): Room {
		const there = this.conversation.where(to);
		return there === null ? "none" : there.comment ? "comment" : "chat";
	}

	private place(): Place {
		const direct = this.conversation.direct();
		if (direct === null) throw new Error("No turn has begun in any chat");
		return direct ? "direct" : "group";
	}

	private recent() {
		return this.memory.recent(RECENT_LIMIT);
	}

	private async triageMail(mail: Mail) {
		const notice = await this.triage.mail(mail);
		if (notice) await this.arrive([notice]);
	}

	private async wake(delay: number) {
		const time = Date.now() + TURN_DELAY_MS + delay;
		if (delay > 0 && this.lifecycle.jobs.list().some((j) => j.id === "turn" && j.time <= time))
			return;
		await this.lifecycle.jobs.push({ id: "turn", fn: "turn", time });
	}

	private async tick() {
		const now = Date.now();
		for (const source of this.sources) await source.tick(now);
	}

	private async resume() {
		const queued = this.events.queued(this.conversation.home());
		if (queued && !queued.said && !this.lifecycle.jobs.get("turn")) await this.wake(0);
	}

	private async turn(): Promise<LifecycleJobOutcome> {
		const queued = this.events.queued(this.conversation.home());
		if (!queued) return;
		if (queued.chat === null) throw new Error("No direct chat to speak in");
		const same = queued.chat === this.conversation.current();
		const busy = (await this.harness.session().busy()) || (await this.harness.pending()).length > 0;
		if (busy && !same) return { rescheduleAt: Date.now() + BUSY_RETRY_MS };
		if (!busy || queued.said) await this.persona.observe({ kind: "wake" });
		this.persona.recall(queued.said);
		if (queued.said) await this.memory.recall(queued.said);
		await this.harness.submit(`${await brief(this.persona, this.modules)}\n${queued.input}`, {
			operationId: queued.ids.join(" "),
			whenBusy: busy ? "steer" : "reject",
		});
		this.conversation.begin(queued.chat);
		this.events.done(queued.ids, !busy);
		if (this.events.queued(this.conversation.home()))
			return { rescheduleAt: Date.now() + TURN_DELAY_MS };
	}

	private async plan(at: number | null) {
		if (at === null) await this.lifecycle.jobs.cancel("plan");
		else await this.lifecycle.jobs.push({ id: "plan", fn: "plan", time: at });
	}

	private async weigh(said: string) {
		await this.memory.weigh(said);
		await this.plans.weigh(said);
	}

	private async look(name: ChannelName, ref: string) {
		return describe(this.eyes, await sight(this.env.IMAGES, await channel(name).image(ref)));
	}
}

export const Companion = defineDurableObject({ name: "companion", class: CompanionObject });
export default Companion;
