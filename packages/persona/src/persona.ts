import { clip, pundit, To, tool, type Tool } from "@my-agent/core";
import * as v from "valibot";
import { resting } from "./body";
import { parseCharacter, type Character, type Entry } from "./character";
import * as engine from "./engine";
import type { Snapshot, Turn, View } from "./engine";
import { segment, type GenerationPolicy } from "./expression";
import type { Decide } from "@my-agent/decide";
import { fromAnswers, parsePerception, PERCEPTION, perceptionState, type Gesture } from "./sense";
import { deriveTraits, type Traits } from "./traits";
import { GO_EMOTIONS } from "./user";

export interface Perceived {
	reply: boolean;
	risk: boolean;
	gesture: Gesture | null;
}

export interface Message {
	text: string;
	recent: string[];
	addressed: boolean;
}

export interface PersonaStore {
	load(): Promise<engine.Stored | null>;
	save(snapshot: Snapshot): Promise<void>;
}

export interface Utterance {
	text: string;
	typingMs: number;
	thinkingMs: number;
	to: number | null;
}

export type Room = "chat" | "comment" | "none";

export interface PersonaOptions {
	character: string;
	theirs: string | null;
	store: PersonaStore;
	say(message: Utterance): Promise<void>;
	room: (to: number | null) => Room;
	clock: () => number;
	random: () => number;
	decide: Decide | null;
}

export type ChatEvent = { kind: "user"; text: string } | { kind: "wake" };

const causeOf = (text: string) => clip(text, 40);
export type Heartbeat = engine.Beat;

export interface Inspection extends View {
	snapshot: Snapshot;
	policy: GenerationPolicy;
	traits: Traits;
}

export interface Persona {
	character: Character;
	theirs: string;
	traits: Traits;
	tools: Tool[];
	observe(event: ChatEvent): Promise<void>;
	perceive(message: Message): Promise<Perceived | null>;
	recall(cue: string | null): void;
	turn(): Promise<Turn>;
	heartbeat(): Promise<Heartbeat>;
	browse(): Promise<boolean>;
	awake(): Promise<boolean>;
	inspect(): Promise<Inspection>;
}

const unit = v.pipe(v.number(), v.minValue(-1), v.maxValue(1));
const share = v.pipe(v.number(), v.minValue(0), v.maxValue(1));
const ReflectArgs = v.object({ closer: unit, trust: unit, change: v.string() });
const AppraiseArgs = v.object({
	cause: v.pipe(v.string(), v.nonEmpty(), v.description("What happened, in a short phrase")),
	desirability: v.nullish(
		v.pipe(unit, v.description("How good (+) or bad (−) the event is for you")),
		null,
	),
	prospect: v.nullish(
		v.pipe(
			v.picklist(["unconfirmed", "confirmed", "disconfirmed"]),
			v.description("Set when the event is something anticipated"),
		),
		null,
	),
	fortune: v.nullish(
		v.pipe(
			v.object({ of: v.picklist(["user", "liked", "disliked"]), desirability: unit }),
			v.description(
				"How good or bad the event is for the user, or for someone you like or dislike",
			),
		),
		null,
	),
	action: v.nullish(
		v.pipe(
			v.object({ agent: v.picklist(["self", "user"]), praiseworthiness: unit }),
			v.description("Someone's action, judged by your values"),
		),
		null,
	),
	appealingness: v.nullish(
		v.pipe(unit, v.description("How appealing a thing, person or idea is to you")),
		null,
	),
	novelty: v.nullish(
		v.pipe(share, v.description("How sudden or unexpected it is, 0 (expected) to 1")),
		null,
	),
	relevance: v.nullish(
		v.pipe(share, v.description("How much it matters to you, 0 (not at all) to 1")),
		null,
	),
	control: v.nullish(
		v.pipe(unit, v.description("How far you can do something about it: −1 (nothing) to 1 (fully)")),
		null,
	),
});
const NoticeArgs = v.object({
	emotions: v.pipe(
		v.array(
			v.object({
				label: v.picklist(GO_EMOTIONS),
				intensity: v.pipe(v.number(), v.minValue(0), v.maxValue(1)),
			}),
		),
		v.minLength(1),
		v.maxLength(3),
	),
	need: v.nullish(
		v.pipe(v.string(), v.description("What the user seems to need right now, a few words")),
		null,
	),
	cause: v.pipe(v.string(), v.nonEmpty()),
	risk: v.pipe(
		v.boolean(),
		v.description("True if there is any sign of self-harm, suicide, abuse or an emergency"),
	),
});
const SendArgs = v.object({ text: v.pipe(v.string(), v.nonEmpty(), v.maxLength(2000)), to: To });
const ZzzArgs = v.object({ hours: v.pipe(v.number(), v.minValue(1), v.maxValue(12)) });

function gaussianFrom(random: () => number) {
	return () => Math.sqrt(-2 * Math.log(1 - random())) * Math.cos(2 * Math.PI * random());
}

export function createPersona(options: PersonaOptions): Persona {
	const character = parseCharacter(options.character);
	const e: engine.Engine = {
		character,
		traits: deriveTraits(character.ocean),
		gaussian: gaussianFrom(options.random),
		senses: options.decide !== null,
		theirs: options.theirs === null ? character.timezone : options.theirs,
	};
	let cached: Snapshot | null = null;

	async function current(): Promise<Snapshot> {
		const now = options.clock();
		if (!cached) {
			const stored = await options.store.load();
			cached = stored ? engine.upgrade(e, stored, now) : engine.initial(e, now);
		}
		cached = engine.advance(e, cached, now);
		return cached;
	}

	async function update<T>(change: (s: Snapshot) => [Snapshot, T]): Promise<T> {
		const [next, result] = change(await current());
		cached = next;
		await options.store.save(next);
		return result;
	}

	async function speak(text: string, to: number | null, whole: boolean): Promise<string> {
		if (pundit(text))
			return "not sent: this reads like a commentator drawing a conclusion. Drop the summary and say your own reaction, then send again";
		const room = options.room(to);
		if (room === "none")
			return to === null
				? "not sent: there is no chat here to send into; act with the tools of where you are, or do nothing"
				: `not sent: there is no message #${to} to answer; use the #n of a message you can see`;
		const now = await current();
		const { length, maxBubbles } = engine.policy(e, now);
		const comment = room === "comment";
		const left = (comment ? 1 : maxBubbles) - now.turn.bubbles;
		if (left <= 0)
			return comment
				? "you already left your comment under this post; stop sending"
				: "bubble limit for this turn reached; stop sending";
		const bubbles = whole || comment ? [text] : segment(text, length.max);
		if (bubbles.length > left || bubbles.some((b) => !whole && b.length > 2 * length.max))
			return `too long; say it in at most ${left} short messages of about ${length.max} characters`;
		for (const bubble of bubbles) {
			const pace = await update((s) => {
				const next = engine.bubble(e, s, bubble.length);
				return next ? [next.snapshot, next.pace] : [s, null];
			});
			if (pace === null) return "bubble limit for this turn reached; stop sending";
			await options.say({ text: bubble, to, ...pace });
		}
		return bubbles.length > 1 ? `sent as ${bubbles.length} messages` : "sent";
	}

	const names = character.profile.map((p) => p.name);
	const [first, ...rest] = names;
	const topics: [string, ...string[]] | null = first === undefined ? null : [first, ...rest];
	let cued: Entry[] = [];
	const all: Tool[] = [
		tool(
			"send",
			"Send a chat message to the user. Longer text is split at sentence ends into several bubbles; under a post it is one comment, sent whole. Do not call it to stay silent.",
			SendArgs,
			({ text, to }) => speak(text, to, false),
		),
		tool(
			"draft",
			"Show them a piece of writing they asked you for, like a post you are about to make, as one whole message; chat length does not apply. Say anything else with send.",
			SendArgs,
			({ text, to }) => speak(text, to, true),
		),
		tool(
			"appraise",
			options.decide
				? "Record how something beyond the user's message affects you (your own words or actions, a thought), as OCC appraisal variables. The user's messages are appraised for you."
				: "Record how something affects you, as OCC appraisal variables. Do not name an emotion; it is derived from these values.",
			AppraiseArgs,
			(args) =>
				update((s) => {
					const { snapshot, added, delta } = engine.feel(e, s, args);
					const surprise =
						delta === null
							? ""
							: ` (${delta > 0.1 ? "better" : delta < -0.1 ? "worse" : "as"} than expected)`;
					return [
						snapshot,
						`${added.length ? `felt: ${added.join(", ")}` : "no emotion"}${surprise}`,
					];
				}),
		),
		tool(
			"notice",
			options.decide
				? "Record the emotions (GoEmotions labels) and need you perceive in the user's last messages, only when your state says they could not be read for you."
				: "Record the emotions (GoEmotions labels) and need you perceive in the user's last messages.",
			NoticeArgs,
			(args) => update((s) => [engine.notice(s, args), "noted"]),
		),
		tool(
			"reflect",
			"Once a night, after the diary: how today moved you two. `closer` and `trust` from -1 (much further apart) to 1 (much closer), weighing how much you both opened up and how evenly. `change`: one sentence on how you yourself have changed lately, or empty.",
			ReflectArgs,
			(args) =>
				update((s) => {
					const next = engine.reflect(e, s, args);
					return next ? [next, "reflected"] : [s, "already reflected today"];
				}),
		),
		...(topics
			? [
					tool(
						"about_me",
						"Look up your own particulars you do not keep in mind, one topic at a time. Bring up only what the moment needs.",
						v.object({ topic: v.picklist(topics) }),
						async ({ topic }) =>
							character.profile.find((p) => p.name === topic)?.text ?? "nothing noted",
					),
				]
			: []),
		{
			...tool(
				"zzz",
				"Go to sleep for some hours, when you are exhausted. Messages wait until you wake.",
				ZzzArgs,
				({ hours }) =>
					update((s) => {
						if (engine.crisis(s))
							throw new Error("not now: the user may be in danger; stay with them");
						if (!resting(engine.view(e, s).alertness))
							throw new Error(
								"you are not sleepy. zzz is for sleep, not for ending a turn: call done for that",
							);
						const { snapshot, until } = engine.sleepFor(s, hours);
						return [snapshot, `asleep until ${new Date(until).toISOString()}`];
					}),
			),
			ends: true,
		},
		{
			...tool(
				"done",
				"End this turn, on its own once all you meant to say and do is done, or right away to stay silent.",
				v.object({}),
				async () => "turn ended",
			),
			ends: true,
		},
	];

	return {
		character,
		theirs: e.theirs,
		traits: e.traits,
		tools: all,
		async observe(event) {
			await update((s) => [
				event.kind === "user" ? engine.userMessage(e, s, event.text) : engine.wake(s),
				null,
			]);
		},
		async perceive({ text, recent, addressed }) {
			if (options.decide === null) return null;
			const answers = await options.decide(perceptionState(character, text, recent), PERCEPTION);
			const reading = fromAnswers(parsePerception(answers), causeOf(text), addressed);
			await update((s) => [engine.sensed(e, s, reading).snapshot, null]);
			return { reply: reading.reply, risk: reading.perception.risk, gesture: reading.gesture };
		},
		recall(cue) {
			cued =
				cue === null
					? []
					: character.profile.filter((p) => [p.name, ...p.keys].some((k) => cue.includes(k)));
		},
		async turn() {
			const turn = engine.turn(e, await current());
			if (!cued.length) return turn;
			const notes = cued.map((p) => `### ${p.name}\n${p.text}`).join("\n\n");
			return {
				...turn,
				dynamic: `${turn.dynamic}\n\n## 跟这次话题有关的你的事\n是你自己的事，用得上就自然带出来，用不上就不提，不成串念出来。\n\n${notes}`,
			};
		},
		heartbeat: () =>
			update<Heartbeat>((s) => {
				const { snapshot, beat } = engine.heartbeat(e, s, options.random());
				return [snapshot, beat];
			}),
		browse: () =>
			update((s) => {
				const { snapshot, browse } = engine.browse(e, s);
				return [snapshot, browse];
			}),
		async awake() {
			return !resting(engine.view(e, await current()).alertness);
		},
		async inspect() {
			const s = await current();
			return { snapshot: s, ...engine.view(e, s), policy: engine.policy(e, s), traits: e.traits };
		},
	};
}
