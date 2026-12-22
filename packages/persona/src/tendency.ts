import * as v from "valibot";
import type { ActiveEmotion, OccEmotion } from "./affect";
import type { Traits } from "./traits";

const Tendency = v.picklist([
	"approach",
	"confront",
	"repair",
	"withdraw",
	"reject",
	"attend",
	"explore",
]);
export type Tendency = v.InferOutput<typeof Tendency>;
const TENDENCIES = Tendency.options;

const TENDENCY: Record<OccEmotion, Tendency> = {
	joy: "approach",
	hope: "approach",
	love: "approach",
	liking: "approach",
	gratitude: "approach",
	admiration: "approach",
	happyFor: "approach",
	pride: "approach",
	gratification: "approach",
	satisfaction: "approach",
	longing: "approach",
	relief: "attend",
	anger: "confront",
	reproach: "confront",
	remorse: "repair",
	pity: "repair",
	fear: "withdraw",
	shame: "withdraw",
	distress: "withdraw",
	fearsConfirmed: "withdraw",
	disappointment: "withdraw",
	resentment: "withdraw",
	disliking: "reject",
	hate: "reject",
	gloating: "reject",
	surprise: "attend",
	boredom: "explore",
};

const APPROACH = new Set<Tendency>(["approach", "confront", "repair", "explore"]);

export function actionTendency(
	emotions: ActiveEmotion[],
	traits: Traits,
): { tendency: Tendency; strength: number } | null {
	const scored = TENDENCIES.map((tendency) => ({
		tendency,
		strength:
			(APPROACH.has(tendency) ? traits.bas : tendency === "attend" ? 0.5 : traits.bis) *
			emotions
				.filter((e) => TENDENCY[e.kind] === tendency)
				.reduce((sum, e) => sum + e.intensity, 0),
	}));
	const best = scored.reduce((a, b) => (b.strength > a.strength ? b : a));
	return best.strength >= 0.2 ? best : null;
}

export function cognitiveMode(arousal: number, stress: number): "reflective" | "reactive" {
	return arousal > 0.6 || stress > 0.4 ? "reactive" : "reflective";
}
