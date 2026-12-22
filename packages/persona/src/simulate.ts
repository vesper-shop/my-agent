import type { Appraisal } from "./affect";
import type { Character } from "./character";
import * as engine from "./engine";
import type { Snapshot } from "./engine";
import { strongest } from "./drives";
import { stage } from "./relationship";
import { momentumMood } from "./reward";
import { deriveTraits } from "./traits";
import type { Sensed } from "./sense";
import type { Perception } from "./user";

export type SimEvent =
	| { at: number; user: string }
	| { at: number; appraise: Appraisal }
	| { at: number; notice: Omit<Perception, "at"> }
	| { at: number; companion: string }
	| { at: number; heartbeat: true }
	| { at: number; reflect: engine.Reflection }
	| { at: number; zzz: number }
	| { at: number; sensed: Sensed };

export interface Sample {
	at: number;
	p: number;
	a: number;
	d: number;
	momentum: number;
	expectation: number;
	stress: number;
	tiredness: number;
	alertness: string;
	tendency: string | null;
	mode: string;
	grip: boolean;
	temperature: number;
	lengthMax: number;
	maxBubbles: number;
	reasoning: string;
	stakes: boolean;
	userP: number;
	userConfidence: number;
	intimacy: number;
	trust: number;
	stage: string;
	drive: string;
	driveValue: number;
	signals: string[];
	emotions: string[];
}

export interface Beat {
	at: number;
	act: boolean;
	reason: string;
}

export interface Run {
	samples: Sample[];
	beats: Beat[];
	felt: {
		at: number;
		cause: string;
		emotions: { kind: string; intensity: number }[];
		delta: number | null;
	}[];
	final: Snapshot;
}

export function seeded(seed: number): () => number {
	let a = seed >>> 0;
	return () => {
		a = (a + 0x6d2b79f5) >>> 0;
		let t = a;
		t = Math.imul(t ^ (t >>> 15), t | 1);
		t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
		return ((t ^ (t >>> 14)) >>> 0) / 4_294_967_296;
	};
}

export function simulate(options: {
	character: Character;
	start: number;
	end: number;
	events: SimEvent[];
	everyMs: number;
	seed: number;
}): Run {
	const { character, start, end, everyMs } = options;
	const roll = seeded(options.seed);
	const e: engine.Engine = {
		character,
		traits: deriveTraits(character.ocean),
		gaussian: () => 0,
		senses: false,
		theirs: character.timezone,
	};
	let s: Snapshot = engine.initial(e, start);
	const queue = [...options.events].sort((x, y) => x.at - y.at);
	const run: Run = { samples: [], beats: [], felt: [], final: s };

	const apply = (ev: SimEvent) => {
		s = engine.advance(e, s, ev.at);
		if ("user" in ev) s = engine.wake(engine.userMessage(e, s, ev.user));
		else if ("appraise" in ev) {
			const before = s.emotions.length;
			const r = engine.feel(e, s, ev.appraise);
			s = r.snapshot;
			run.felt.push({
				at: ev.at,
				cause: ev.appraise.cause,
				delta: r.delta,
				emotions: s.emotions.slice(before).map((x) => ({ kind: x.kind, intensity: x.intensity })),
			});
		} else if ("sensed" in ev) {
			const before = s.emotions.length;
			const r = engine.sensed(e, s, ev.sensed);
			s = r.snapshot;
			if (ev.sensed.appraisal)
				run.felt.push({
					at: ev.at,
					cause: ev.sensed.appraisal.cause,
					delta: r.delta,
					emotions: s.emotions.slice(before).map((x) => ({ kind: x.kind, intensity: x.intensity })),
				});
		} else if ("notice" in ev) s = engine.notice(s, ev.notice);
		else if ("companion" in ev) s = engine.companionMessage(e, s);
		else if ("heartbeat" in ev) {
			const r = engine.heartbeat(e, engine.wake(s), false, roll());
			s = engine.reached(r.snapshot);
			run.beats.push({ at: ev.at, act: r.beat.act, reason: r.beat.act ? "open" : r.beat.reason });
		} else if ("reflect" in ev) {
			const reflected = engine.reflect(e, s, ev.reflect);
			if (reflected) s = reflected;
		} else s = engine.sleepFor(s, ev.zzz).snapshot;
	};

	for (let t = start; t <= end; t += everyMs) {
		for (let next = queue[0]; next && next.at <= t; next = queue[0]) {
			queue.shift();
			apply(next);
		}
		s = engine.advance(e, s, t);
		const v = engine.view(e, s);
		const p = engine.policy(e, s);
		const drive = strongest(s.drives);
		const driveValue = s.drives[drive];
		run.samples.push({
			at: t,
			p: s.mood.p,
			a: s.mood.a,
			d: s.mood.d,
			momentum: momentumMood(s.momentum),
			expectation: s.momentum.v,
			stress: s.stress,
			tiredness: v.tiredness,
			alertness: v.alertness,
			tendency: v.tendency ? v.tendency.tendency : null,
			mode: v.mode,
			grip: v.grip,
			temperature: p.temperature,
			lengthMax: p.length.max,
			maxBubbles: p.maxBubbles,
			reasoning: p.reasoning,
			stakes: engine.stakes(s),
			userP: v.userState.p,
			userConfidence: v.userConfidence,
			intimacy: s.relationship.intimacy,
			trust: s.relationship.trust,
			stage: stage(s.relationship),
			drive,
			driveValue,
			signals: s.signals,
			emotions: s.emotions.filter((x) => x.intensity >= 0.2).map((x) => x.kind),
		});
	}
	run.final = s;
	return run;
}
