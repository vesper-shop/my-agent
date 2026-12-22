import { HOUR, living } from "@my-agent/core";
import { advanceAffect, appraise, longing, type ActiveEmotion, type Appraisal } from "./affect";
import {
	advanceBody,
	alertness,
	resting,
	spend,
	tiredness,
	type Alertness,
	type Body,
} from "./body";
import type { Character } from "./character";
import { advanceDrives, release, satisfy, type Drive, type Drives } from "./drives";
import { newLedger, proactiveGate, type ProactiveLedger } from "./proactive";
import { dynamicSection, since, stableSection } from "./prompt";
import type { Momentum } from "./reward";
import type { Sensed } from "./sense";
import { contact, cool, develop, newRelationship, stage, type Relationship } from "./relationship";
import { generationPolicy, pace, type GenerationPolicy, type Pace } from "./expression";
import { actionTendency, cognitiveMode, type Tendency } from "./tendency";
import type { Pad, Traits } from "./traits";
import {
	confidence,
	predictBelief,
	newUserModel,
	perceive,
	recordUserMessage,
	signals,
	type Perception,
	type Signal,
	type UserModel,
	hourOf,
	rezone,
} from "./user";

export type Reach = "urge" | "safety";

export interface Snapshot {
	at: number;
	mood: Pad;
	emotions: ActiveEmotion[];
	momentum: Momentum;
	stress: number;
	body: Body;
	drives: Drives;
	relationship: Relationship;
	ledger: ProactiveLedger;
	user: UserModel;
	signals: Signal[];
	evolved: { text: string; day: string }[];
	turn: { appraisals: number; bubbles: number; unread: boolean; reaching: Reach | null };
}

export interface Engine {
	character: Character;
	traits: Traits;
	gaussian: () => number;
	senses: boolean;
	theirs: string;
}

export const localized = (e: Engine, s: Snapshot, now: number): Snapshot =>
	s.user.zone === e.theirs ? s : { ...s, user: rezone(s.user, e.theirs, now) };

export interface View {
	alertness: Alertness;
	tiredness: number;
	grip: boolean;
	mode: "reflective" | "reactive";
	tendency: { tendency: Tendency; strength: number } | null;
	userConfidence: number;
	userState: Pad;
}

const MAX_EVOLVED = 15;
const FRESH_TURN = { appraisals: 0, bubbles: 0, unread: false, reaching: null };

export function initial(e: Engine, now: number): Snapshot {
	const day = living(e.character.timezone).day(now);
	return {
		at: now,
		mood: { ...e.traits.home },
		emotions: [],
		momentum: { v: 0, h: 0 },
		stress: 0,
		body: { social: 0, at: now, sleepUntil: null },
		drives: { connection: 0.3, curiosity: 0.3, expression: 0.2 },
		relationship: newRelationship(now, e.character.bond),
		ledger: newLedger(day),
		user: newUserModel(now, e.theirs),
		signals: [],
		evolved: [],
		turn: FRESH_TURN,
	};
}

export function advance(e: Engine, s: Snapshot, now: number): Snapshot {
	if (now <= s.at) return s;
	const contagion =
		e.traits.contagion * predictBelief(s.user.belief, s.at).pad.p * confidence(s.user.belief, s.at);
	const affect = advanceAffect(
		{ mood: s.mood, emotions: s.emotions, momentum: s.momentum, stress: s.stress },
		e.traits,
		s.at,
		now,
		e.gaussian,
		contagion,
		(at) => longing(at - s.relationship.lastContact, s.relationship.intimacy, e.traits),
	);
	return {
		...s,
		...affect,
		at: now,
		body: advanceBody(s.body, now),
		drives: advanceDrives(s.drives, e.traits, now - s.at),
		relationship: cool(s.relationship, now),
	};
}

const CRISIS_MS = 24 * 3_600_000;
const CRISIS_CHECK_IN_MS = 2 * 3_600_000;

export const crisis = (s: Snapshot) => s.user.riskAt !== null && s.at - s.user.riskAt < CRISIS_MS;
const CRISIS_TENDENCIES = new Set<Tendency>(["approach", "repair", "attend"]);

export function view(e: Engine, s: Snapshot): View {
	const tired = tiredness(s.body, e.character, s.at);
	const inCrisis = crisis(s);
	const tendency = actionTendency(s.emotions, e.traits);
	return {
		alertness: inCrisis ? "awake" : alertness(s.body, e.character, s.at),
		tiredness: tired,
		grip: !inCrisis && s.mood.p < -0.4 && (tired > 60 || s.stress > 0.5),
		mode: inCrisis ? "reflective" : cognitiveMode(s.mood.a, s.stress),
		tendency: inCrisis && tendency && !CRISIS_TENDENCIES.has(tendency.tendency) ? null : tendency,
		userConfidence: confidence(s.user.belief, s.at),
		userState: predictBelief(s.user.belief, s.at).pad,
	};
}

export function userMessage(e: Engine, s: Snapshot, text: string): Snapshot {
	const hour = hourOf(e.theirs, s.at);
	return {
		...s,
		body: spend(s.body, e.traits, false),
		drives: satisfy(s.drives, "connection", 0.15),
		relationship: contact(s.relationship, s.at),
		ledger: { ...s.ledger, awaitingReply: false, crisisCheckIn: false },
		turn: { ...s.turn, unread: true, reaching: null },
		signals: signals(s.user, { length: text.length, localHour: hour }),
		user: recordUserMessage(s.user, text.length, hour, s.at),
	};
}

export const wake = (s: Snapshot): Snapshot => ({
	...s,
	turn: { ...FRESH_TURN, unread: s.turn.unread, reaching: s.turn.reaching },
});

export const rest = (s: Snapshot): Snapshot => ({ ...s, turn: { ...s.turn, reaching: null } });

export function reached(s: Snapshot): Snapshot {
	const ledger = { ...s.ledger, awaitingReply: true };
	if (s.turn.reaching === "safety")
		return rest({ ...s, ledger: { ...ledger, crisisCheckIn: true } });
	if (s.turn.reaching === "urge")
		return rest({ ...s, ledger: { ...ledger, sentToday: ledger.sentToday + 1 } });
	return s;
}

const SPEAKING_SATISFIES = 0.05;

export function companionMessage(e: Engine, s: Snapshot): Snapshot {
	return {
		...s,
		body: spend(s.body, e.traits, stakes(s)),
		drives: satisfy(s.drives, "expression", SPEAKING_SATISFIES),
	};
}

const APPRAISAL_SCALE = 0.8;
const APPRAISALS_PER_TURN = 3;

const scale = (n: number | null) => (n === null ? null : n * APPRAISAL_SCALE);

function calibrate(a: Appraisal): Appraisal {
	return {
		...a,
		desirability: scale(a.desirability),
		appealingness: scale(a.appealingness),
		fortune:
			a.fortune === null
				? null
				: { ...a.fortune, desirability: a.fortune.desirability * APPRAISAL_SCALE },
		action:
			a.action === null
				? null
				: { ...a.action, praiseworthiness: a.action.praiseworthiness * APPRAISAL_SCALE },
	};
}

function felt(
	e: Engine,
	s: Snapshot,
	appraisal: Appraisal,
): { snapshot: Snapshot; added: string[]; delta: number | null } {
	const { delta, ...affect } = appraise(
		{ mood: s.mood, emotions: s.emotions, momentum: s.momentum, stress: s.stress },
		e.traits,
		appraisal,
		s.at,
	);
	const fresh = affect.emotions.slice(s.emotions.length);
	const bored = fresh.find((x) => x.kind === "boredom");
	const drives = bored
		? {
				...s.drives,
				curiosity: Math.min(1, s.drives.curiosity + BOREDOM_TO_CURIOSITY * bored.intensity),
			}
		: s.drives;
	return { snapshot: { ...s, ...affect, drives }, added: fresh.map((x) => x.kind), delta };
}
const BOREDOM_TO_CURIOSITY = 0.5;

export function sensed(
	e: Engine,
	s: Snapshot,
	x: Sensed,
): { snapshot: Snapshot; added: string[]; delta: number | null } {
	const noticed = x.perception === null ? s : notice(s, x.perception);
	return x.appraisal
		? felt(e, noticed, x.appraisal)
		: { snapshot: noticed, added: [], delta: null };
}

export function feel(
	e: Engine,
	s: Snapshot,
	appraisal: Appraisal,
): { snapshot: Snapshot; added: string[]; delta: number | null } {
	if (s.turn.appraisals >= APPRAISALS_PER_TURN) return { snapshot: s, added: [], delta: null };
	const r = felt(e, s, calibrate(appraisal));
	return {
		...r,
		snapshot: { ...r.snapshot, turn: { ...s.turn, appraisals: s.turn.appraisals + 1 } },
	};
}

export function bubble(
	e: Engine,
	s: Snapshot,
	chars: number,
): { snapshot: Snapshot; pace: Pace } | null {
	if (s.turn.bubbles >= policy(e, s).maxBubbles) return null;
	const spoken = reached(companionMessage(e, s));
	const snapshot = { ...spoken, turn: { ...spoken.turn, bubbles: s.turn.bubbles + 1 } };
	const opening = s.turn.bubbles === 0;
	const last = s.user.lastMessageAt;
	return {
		snapshot,
		pace: pace({
			alertness: view(e, snapshot).alertness,
			opening,
			waitedMs: opening && last !== null ? s.at - last : 0,
			chars,
			gaussian: e.gaussian,
		}),
	};
}

export function notice(s: Snapshot, perception: Omit<Perception, "at">): Snapshot {
	return {
		...s,
		user: perceive(s.user, { ...perception, at: s.at }),
		turn: { ...s.turn, unread: false },
	};
}

export function sleepFor(s: Snapshot, hours: number): { snapshot: Snapshot; until: number } {
	const until = s.at + hours * 3_600_000;
	return { snapshot: { ...s, body: { ...s.body, sleepUntil: until } }, until };
}

export type Beat = { act: true; safety: boolean; prompt: string } | { act: false; reason: string };

const LOW_MOOD = 0.25;

const WHY: Record<Drive, string> = {
	connection: "你有点想对方了",
	curiosity: "你想到一件有意思的事想聊",
	expression: "你有自己的事想分享",
};

export function heartbeat(
	e: Engine,
	s: Snapshot,
	away: boolean,
	roll: number,
): { snapshot: Snapshot; beat: Beat } {
	const last = s.user.lastMessageAt;
	if (crisis(s)) {
		const due = !s.ledger.crisisCheckIn && last !== null && s.at - last >= CRISIS_CHECK_IN_MS;
		if (!due)
			return {
				snapshot: s,
				beat: { act: false, reason: "crisis: only the safety check-in may speak" },
			};
		return {
			snapshot: { ...s, turn: { ...s.turn, reaching: "safety" } },
			beat: {
				act: true,
				safety: true,
				prompt:
					"（对方之前流露过危险信号，之后一直没有消息。轻轻地问候一下，确认对方是否安全，并再次留下求助渠道；不要施压。）",
			},
		};
	}
	const gate = proactiveGate({
		alertness: view(e, s).alertness,
		away,
		drives: s.drives,
		chance: e.traits.proactiveChance,
		ledger: s.ledger,
		day: living(e.character.timezone).day(s.at),
		roll,
	});
	if (!gate.open)
		return { snapshot: { ...s, ledger: gate.ledger }, beat: { act: false, reason: gate.reason } };
	return {
		snapshot: {
			...s,
			ledger: gate.ledger,
			drives: release(s.drives),
			turn: { ...s.turn, reaching: "urge" },
		},
		beat: {
			act: true,
			safety: false,
			prompt: `（没有新消息，上次聊天是${since(s.at - s.relationship.lastContact)}前。${s.mood.p < e.traits.home.p - LOW_MOOD ? "你心情不太好，想找ta说说话，撒个娇也行" : WHY[gate.drive]}。可以说说今天在忙的事、遇到的事、刷到的有意思的东西，或者接着上次的话题；如果现在开口自然，就用 send 说点什么；不合适就什么都不发。）`,
		},
	};
}

const CURIOUS = 0.6;
const BROWSE_SATISFIES = 0.3;

export function browse(e: Engine, s: Snapshot): { snapshot: Snapshot; browse: boolean } {
	const { alertness } = view(e, s);
	if (resting(alertness) || s.drives.curiosity < CURIOUS) return { snapshot: s, browse: false };
	return {
		snapshot: { ...s, drives: satisfy(s.drives, "curiosity", BROWSE_SATISFIES) },
		browse: true,
	};
}

export interface Reflection {
	closer: number;
	trust: number;
	change: string;
}

export function reflect(e: Engine, s: Snapshot, r: Reflection): Snapshot | null {
	const day = living(e.character.timezone).day(s.at);
	if (s.relationship.reflected === day) return null;
	const change = r.change.trim();
	return {
		...s,
		relationship: develop(s.relationship, r, day),
		evolved: change ? [...s.evolved, { text: change, day }].slice(-MAX_EVOLVED) : s.evolved,
	};
}

const LINGERING_MS = 3 * HOUR;

const recentSignals = (s: Snapshot) =>
	s.user.lastMessageAt !== null && s.at - s.user.lastMessageAt < LINGERING_MS ? s.signals : [];

export function stakes(s: Snapshot): boolean {
	const distressed = s.user.recent.some(
		({ at, emotions }) =>
			s.at - at < LINGERING_MS && emotions.some((x) => DISTRESS.has(x.label) && x.intensity >= 0.6),
	);
	const low =
		predictBelief(s.user.belief, s.at).pad.p < -0.3 && confidence(s.user.belief, s.at) > 0.3;
	return distressed || low || recentSignals(s).includes("much_shorter") || crisis(s);
}

const DISTRESS = new Set([
	"grief",
	"sadness",
	"fear",
	"nervousness",
	"remorse",
	"disappointment",
	"embarrassment",
]);

export function policy(e: Engine, s: Snapshot): GenerationPolicy {
	const v = view(e, s);
	return generationPolicy({
		openness: e.character.ocean.O,
		extraversion: e.character.ocean.E,
		alertness: v.alertness,
		tiredness: v.tiredness,
		arousal: s.mood.a,
		stress: s.stress,
		mode: v.mode,
		tendency: v.tendency ? v.tendency.tendency : null,
		stage: stage(s.relationship),
		stakes: stakes(s),
		crisis: crisis(s),
	});
}

export interface Turn {
	stable: string;
	dynamic: string;
	policy: GenerationPolicy;
}

export function turn(e: Engine, s: Snapshot): Turn {
	const v = view(e, s);
	const p = policy(e, s);
	const dynamic = dynamicSection({
		character: e.character,
		now: s.at,
		mood: s.mood,
		emotions: s.emotions,
		stress: s.stress,
		alertness: v.alertness,
		grip: v.grip,
		mode: v.mode,
		tendency: v.tendency,
		drives: s.drives,
		relationship: s.relationship,
		user: s.user,
		userConfidence: v.userConfidence,
		userState: v.userState,
		signals: recentSignals(s),
		crisis: crisis(s),
		unread: e.senses && s.turn.unread,
	});
	const pacing = `\n\n这一轮每条消息大约 ${p.length.min}–${p.length.max} 字，最多 ${p.maxBubbles} 条；ta要你写的东西（比如一段草稿）用 draft 整段发，不受这个限制。`;
	return {
		stable: stableSection(
			e.character,
			s.evolved.map((t) => t.text),
			e.senses,
		),
		dynamic: dynamic + pacing,
		policy: p,
	};
}
