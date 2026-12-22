/// <reference types="node" />
import { describe, expect, it } from "vite-plus/test";
import { appraise, dominantEmotion, type Appraisal, type OccEmotion } from "../src/affect";
import { deriveTraits } from "../src/traits";
import {
	accuracy,
	confusion,
	loadEvents,
	macroF1,
	spearman,
	type Event,
	type Label,
} from "./envent";

const AS_LABEL: Record<OccEmotion, Label> = {
	joy: "joy",
	distress: "sadness",
	hope: "joy",
	fear: "fear",
	satisfaction: "joy",
	fearsConfirmed: "fear",
	relief: "relief",
	disappointment: "sadness",
	happyFor: "joy",
	pity: "sadness",
	resentment: "anger",
	gloating: "joy",
	pride: "pride",
	shame: "shame",
	admiration: "trust",
	reproach: "anger",
	gratification: "pride",
	remorse: "guilt",
	gratitude: "trust",
	anger: "anger",
	liking: "joy",
	disliking: "disgust",
	love: "joy",
	hate: "disgust",
	surprise: "surprise",
	boredom: "boredom",
	longing: "sadness",
};

export function toAppraisal(e: Event): Appraisal {
	const a = e.a;
	const desirability = a.pleasantness - a.unpleasantness;
	const clash = Math.max(a.standards, a.social_norms);
	const agent =
		a.self_responsblt >= 0.5 && a.self_responsblt >= a.other_responsblt
			? "self"
			: a.other_responsblt >= 0.5
				? "user"
				: null;
	const appraisal: Appraisal = {
		cause: e.id,
		desirability: null,
		prospect: null,
		fortune: null,
		action: null,
		appealingness: desirability * (1 - a.goal_relevance),
		novelty: (a.suddenness + (1 - a.predict_event)) / 2,
		relevance: a.goal_relevance,
		control: 2 * a.self_control - 1,
	};
	if (agent)
		return {
			...appraisal,
			desirability: Math.abs(desirability) >= 0.25 ? desirability : null,
			action: { agent, praiseworthiness: clash >= 0.5 ? -clash : Math.max(0, desirability) },
		};
	if (Math.abs(desirability) < 0.25) return appraisal;
	if (Math.min(a.pleasantness, a.unpleasantness) >= 0.4)
		return { ...appraisal, desirability: -Math.abs(desirability), prospect: "disconfirmed" };
	if ((a.urgency + 1 - a.predict_conseq) / 2 >= 0.65 && desirability < 0)
		return { ...appraisal, desirability, prospect: "unconfirmed" };
	return { ...appraisal, desirability };
}

function felt(e: Event) {
	const traits = deriveTraits(e.ocean);
	const appraisal = toAppraisal(e);
	const calm = { mood: traits.home, emotions: [], momentum: { v: 0, h: 0 }, stress: 0 };
	const top = dominantEmotion(appraise(calm, traits, appraisal, 0).emotions);
	return top && { ...top, halfLifeMin: traits.emotionHalfLifeMin * top.persistence };
}

const predict = (e: Event): Label => {
	const top = felt(e);
	return top ? AS_LABEL[top.kind] : "no-emotion";
};

const DURATION_RANK: Record<NonNullable<Event["duration"]>, number> = {
	seconds: 0,
	minutes: 1,
	hours: 2,
	days: 3,
	weeks: 4,
};
const NEGATIVE = new Set<Label>(["anger", "disgust", "fear", "guilt", "sadness", "shame"]);
const POSITIVE = new Set<Label>(["joy", "pride", "relief", "trust"]);

describe("crowd-enVENT", () => {
	const { train, test } = loadEvents();
	it("appraisal → emotion", () => {
		const score = (events: Event[]) => events.map((e): [Label, Label] => [e.label, predict(e)]);
		const tr = score(train);
		const te = score(test);
		console.log(
			`train macroF1=${macroF1(tr).toFixed(3)} | test accuracy=${accuracy(te).toFixed(3)} macroF1=${macroF1(te).toFixed(3)}`,
		);
		console.log(confusion(te));
		expect(macroF1(te)).toBeGreaterThan(0.2);
	});

	it("intensity and duration", () => {
		const rows = test.flatMap((e) => {
			const top = felt(e);
			return top && e.duration ? [{ e, top, duration: DURATION_RANK[e.duration] }] : [];
		});
		const intensity = spearman(rows.map((r) => ({ x: r.top.intensity, y: r.e.intensity })));
		const duration = spearman(rows.map((r) => ({ x: r.top.halfLifeMin, y: r.duration })));
		console.log(
			`test n=${rows.length} intensity ρ=${intensity.toFixed(3)} duration ρ=${duration.toFixed(3)}`,
		);
		expect(intensity).toBeGreaterThan(0);
		expect(duration).toBeGreaterThan(0);
	});

	it("personality gains", () => {
		const people = [...train, ...test];
		const rho = (labels: Set<Label>, trait: "N" | "E") => {
			const group = people.filter((e) => labels.has(e.label));
			return spearman(group.map((e) => ({ x: e.ocean[trait], y: e.intensity })));
		};
		const n = rho(NEGATIVE, "N");
		const e = rho(POSITIVE, "E");
		console.log(
			`neuroticism × negative intensity ρ=${n.toFixed(3)} | extraversion × positive ρ=${e.toFixed(3)}`,
		);
		expect(n).toBeGreaterThan(0);
	});
});
