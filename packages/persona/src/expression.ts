import type { Alertness } from "./body";
import type { Stage } from "./relationship";
import type { Tendency } from "./tendency";
import type { Traits } from "./traits";

export interface GenerationPolicy {
	temperature: number;
	maxOutputTokens: number;
	reasoning: "none" | "low" | "medium";
	reasoningTokens: number;
	tier: "fast" | "main";
	length: { min: number; max: number };
	maxBubbles: number;
	because: string[];
}

export interface ExpressionInput {
	traits: Traits;
	openness: number;
	extraversion: number;
	alertness: Alertness;
	tiredness: number;
	arousal: number;
	stress: number;
	mode: "reflective" | "reactive";
	tendency: Tendency | null;
	stage: Stage;
	stakes: boolean;
	crisis: boolean;
}

const clamp = (n: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, n));
const round2 = (n: number) => Math.round(n * 100) / 100;

const ENGAGEMENT: Record<Tendency, number> = {
	approach: 1.25,
	repair: 1.15,
	confront: 1,
	attend: 1,
	withdraw: 0.6,
	reject: 0.7,
	explore: 0.9,
};
const STAGE_LENGTH: Record<Stage, number> = {
	orientation: 0.8,
	exploratory: 0.95,
	affective: 1.05,
	stable: 1.1,
};
const TOKENS_PER_CHAR = 1.3;
const TOOL_CALL_OVERHEAD = 60;
const DRAFT_CHARS = 500;

export function generationPolicy(x: ExpressionInput): GenerationPolicy {
	const because: string[] = [];
	const rested = x.alertness === "asleep" ? 0.1 : clamp(1 - x.tiredness / 100, 0.1, 1);
	const energy = x.crisis ? Math.max(rested, 0.6) : rested;

	const tonic = (x.arousal + 1) / 2;
	const temperature = round2(
		clamp(
			0.6 + 0.2 * x.openness + 0.3 * Math.abs(tonic - 0.45) + 0.15 * x.stress,
			0.5,
			x.crisis ? 0.7 : 1,
		),
	);

	const engagement = x.tendency ? ENGAGEMENT[x.tendency] : 1;
	const raw = 10 + 40 * energy * (0.6 + 0.8 * x.extraversion) * engagement * STAGE_LENGTH[x.stage];
	const target = clamp(Math.round(raw / 10) * 10, 10, 60);
	const length = { min: Math.max(2, Math.round(target / 4)), max: Math.round(target) };

	let maxBubbles =
		x.alertness === "asleep"
			? 1
			: clamp(
					1 +
						Math.round(2 * energy * (0.4 + 0.6 * x.extraversion)) +
						(x.tendency === "approach" ? 1 : 0),
					1,
					4,
				);
	if (x.stakes || x.crisis) maxBubbles = Math.max(maxBubbles, 2);

	let reasoning: GenerationPolicy["reasoning"] = "low";
	if (x.mode === "reactive" || x.alertness === "sleepy" || x.alertness === "asleep") {
		reasoning = "none";
		because.push(x.mode === "reactive" ? "reactive mode" : x.alertness);
	}
	if (x.stakes || x.crisis) {
		reasoning = "medium";
		because.push(x.crisis ? "crisis: user may be in danger" : "user needs care");
	}
	const reasoningTokens = { none: 0, low: 512, medium: 2048 }[reasoning];
	const tier =
		!x.stakes && !x.crisis && (x.alertness === "sleepy" || x.alertness === "asleep")
			? "fast"
			: "main";

	const maxOutputTokens = Math.round(
		reasoningTokens +
			maxBubbles * (length.max * TOKENS_PER_CHAR + TOOL_CALL_OVERHEAD) +
			DRAFT_CHARS * TOKENS_PER_CHAR +
			3 * TOOL_CALL_OVERHEAD +
			200,
	);
	because.push(
		`energy ${round2(energy)}`,
		`arousal ${round2(x.arousal)}`,
		`stress ${round2(x.stress)}`,
	);
	return {
		temperature,
		maxOutputTokens,
		reasoning,
		reasoningTokens,
		tier,
		length,
		maxBubbles,
		because,
	};
}

export interface Pace {
	thinkingMs: number;
	typingMs: number;
}

const REPLY_MEDIAN_MS: Record<Alertness, number> = {
	awake: 2500,
	tired: 5000,
	sleepy: 10_000,
	asleep: 30_000,
};
const BUBBLE_GAP_MS = 600;
const TYPING_MS_PER_CHAR: Record<Alertness, number> = {
	awake: 600,
	tired: 750,
	sleepy: 900,
	asleep: 1100,
};

export interface PaceInput {
	alertness: Alertness;
	opening: boolean;
	waitedMs: number;
	chars: number;
	gaussian: () => number;
}

export function pace(x: PaceInput): Pace {
	const median = x.opening ? REPLY_MEDIAN_MS[x.alertness] : BUBBLE_GAP_MS;
	const pause = Math.min(60_000, median * Math.exp(0.6 * x.gaussian()));
	const typing = x.chars * TYPING_MS_PER_CHAR[x.alertness] * Math.exp(0.2 * x.gaussian());
	return {
		thinkingMs: Math.round(Math.max(0, pause - x.waitedMs)),
		typingMs: Math.round(Math.min(60_000, Math.max(1500, typing))),
	};
}

const SENTENCE = /(?:\([^()\n]*\)|（[^（）\n]*）|[^。！？!?~…\n])*[。！？!?~…]*\n?/g;

export function segment(text: string, max: number): string[] {
	const bubbles: string[] = [];
	let current = "";
	for (const [piece] of text.matchAll(SENTENCE)) {
		if (current.trim() && (current + piece).trim().length > max) {
			bubbles.push(current);
			current = "";
		}
		current += piece;
	}
	bubbles.push(current);
	return bubbles.map((b) => b.trim().replace(/。+$/, "")).filter(Boolean);
}
