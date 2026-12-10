/// <reference types="node" />
import { existsSync, readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import * as v from "valibot";
import type { Ocean } from "../src/character";

const ENVENT_DIR = resolve(import.meta.dirname, "../../../.cache/crowd-envent");

const Label = v.picklist([
	"anger",
	"boredom",
	"disgust",
	"fear",
	"guilt",
	"joy",
	"pride",
	"relief",
	"sadness",
	"shame",
	"surprise",
	"trust",
	"no-emotion",
]);
export type Label = v.InferOutput<typeof Label>;
export const LABELS = Label.options;

const Duration = v.picklist(["seconds", "minutes", "hours", "days", "weeks", "I had none"]);

const scale = (min: number, max: number) =>
	v.pipe(
		v.string(),
		v.toNumber(),
		v.minValue(min),
		v.maxValue(max),
		v.transform((x) => (x - min) / (max - min)),
	);
const appraisal = scale(1, 5);
const tipi = scale(1, 7);

const Row = v.object({
	text_id: v.string(),
	emotion: Label,
	intensity: v.pipe(v.string(), v.toNumber(), v.minValue(1), v.maxValue(5)),
	emotion_duration: Duration,
	suddenness: appraisal,
	familiarity: appraisal,
	predict_event: appraisal,
	pleasantness: appraisal,
	unpleasantness: appraisal,
	goal_relevance: appraisal,
	chance_responsblt: appraisal,
	self_responsblt: appraisal,
	other_responsblt: appraisal,
	predict_conseq: appraisal,
	goal_support: appraisal,
	urgency: appraisal,
	self_control: appraisal,
	other_control: appraisal,
	chance_control: appraisal,
	accept_conseq: appraisal,
	standards: appraisal,
	social_norms: appraisal,
	attention: appraisal,
	not_consider: appraisal,
	effort: appraisal,
	extravert: tipi,
	critical: tipi,
	dependable: tipi,
	anxious: tipi,
	open: tipi,
	quiet: tipi,
	sympathetic: tipi,
	disorganized: tipi,
	calm: tipi,
	conventional: tipi,
});

type Row = v.InferOutput<typeof Row>;

export interface Event {
	id: string;
	label: Label;
	a: Row;
	intensity: number;
	duration: Exclude<Row["emotion_duration"], "I had none"> | null;
	ocean: Ocean;
}

function readTsv(path: string) {
	const [head, ...lines] = readFileSync(path, "utf8").split("\n").filter(Boolean);
	if (!head) throw new Error(`${path} is empty`);
	const keys = head.split("\t");
	return lines.map((line) => {
		const values = line.split("\t");
		return Object.fromEntries(keys.map((key, i) => [key, values[i]]));
	});
}

export function loadEvents(): { train: Event[]; test: Event[] } {
	const corpus = join(ENVENT_DIR, "corpus/crowd-enVent_generation.tsv");
	if (!existsSync(corpus))
		throw new Error(`crowd-enVENT not found at ${ENVENT_DIR}; see bench/envent.ts`);
	// The paper's test split: the ids its appraisal→emotion models were evaluated on.
	const testIds = new Set(
		readTsv(join(ENVENT_DIR, "predictions/AgoldE_model_scaled_42.tsv")).map((r) => r.text_id),
	);
	const events = v.parse(v.array(Row), readTsv(corpus)).map((r): Event => ({
		id: r.text_id,
		label: r.emotion,
		a: r,
		intensity: r.intensity,
		duration: r.emotion_duration === "I had none" ? null : r.emotion_duration,
		ocean: {
			E: (r.extravert + 1 - r.quiet) / 2,
			A: (1 - r.critical + r.sympathetic) / 2,
			C: (r.dependable + 1 - r.disorganized) / 2,
			N: (r.anxious + 1 - r.calm) / 2,
			O: (r.open + 1 - r.conventional) / 2,
		},
	}));
	return {
		train: events.filter((e) => !testIds.has(e.id)),
		test: events.filter((e) => testIds.has(e.id)),
	};
}

export function macroF1(pairs: [Label, Label][]): number {
	const f = LABELS.map((l) => {
		const tp = pairs.filter(([g, p]) => g === l && p === l).length;
		const fp = pairs.filter(([g, p]) => g !== l && p === l).length;
		const fn = pairs.filter(([g, p]) => g === l && p !== l).length;
		const pr = tp + fp ? tp / (tp + fp) : 0;
		const rc = tp + fn ? tp / (tp + fn) : 0;
		return pr + rc ? (2 * pr * rc) / (pr + rc) : 0;
	});
	return f.reduce((a, b) => a + b, 0) / f.length;
}

export const accuracy = (pairs: [Label, Label][]) =>
	pairs.filter(([g, p]) => g === p).length / pairs.length;

export function confusion(pairs: [Label, Label][]): string {
	const lines = [["gold\\pred", ...LABELS.map((l) => l.slice(0, 5))].join("\t")];
	for (const g of LABELS) {
		const row = pairs.filter(([x]) => x === g);
		lines.push(
			[
				g.slice(0, 9),
				...LABELS.map((p) =>
					Math.round((100 * row.filter(([, y]) => y === p).length) / row.length),
				),
			].join("\t"),
		);
	}
	return lines.join("\n");
}

function ranker(values: number[]) {
	const sorted = [...values].sort((a, b) => a - b);
	return (x: number) => (sorted.indexOf(x) + sorted.lastIndexOf(x)) / 2;
}

export function spearman(pairs: { x: number; y: number }[]): number {
	const rx = ranker(pairs.map((p) => p.x));
	const ry = ranker(pairs.map((p) => p.y));
	const ranked = pairs.map((p) => ({ x: rx(p.x), y: ry(p.y) }));
	const mx = ranked.reduce((sum, r) => sum + r.x, 0) / ranked.length;
	const my = ranked.reduce((sum, r) => sum + r.y, 0) / ranked.length;
	const sum = (f: (r: { x: number; y: number }) => number) =>
		ranked.reduce((total, r) => total + f(r), 0);
	const num = sum((r) => (r.x - mx) * (r.y - my));
	return num / Math.sqrt(sum((r) => (r.x - mx) ** 2) * sum((r) => (r.y - my) ** 2));
}
