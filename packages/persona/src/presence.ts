import { moodOctant, type MoodWord, type OccEmotion, type Strength } from "./affect";
import type { Alertness } from "./body";
import type { Drives } from "./drives";
import type { View, Snapshot } from "./engine";
import { stage, type Stage } from "./relationship";
import type { Tendency } from "./tendency";

export interface Presence {
	name: string;
	at: number;
	alertness: Alertness;
	tiredness: number;
	sleepUntil: number | null;
	mood: { p: number; a: number; d: number; word: MoodWord; strength: Strength };
	emotions: { kind: OccEmotion; intensity: number }[];
	stress: number;
	drives: Drives;
	relationship: { stage: Stage; intimacy: number; trust: number };
	tendency: { kind: Tendency; strength: number } | null;
	mode: View["mode"];
}

export function presence(name: string, s: Snapshot, view: View): Presence {
	return {
		name,
		at: s.at,
		alertness: view.alertness,
		tiredness: view.tiredness,
		sleepUntil: s.body.sleepUntil,
		mood: { ...s.mood, ...moodOctant(s.mood) },
		emotions: s.emotions
			.map(({ kind, intensity }) => ({ kind, intensity }))
			.toSorted((a, b) => b.intensity - a.intensity),
		stress: s.stress,
		drives: s.drives,
		relationship: {
			stage: stage(s.relationship),
			intimacy: s.relationship.intimacy,
			trust: s.relationship.trust,
		},
		tendency: view.tendency && { kind: view.tendency.tendency, strength: view.tendency.strength },
		mode: view.mode,
	};
}
