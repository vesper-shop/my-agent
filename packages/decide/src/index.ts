import { Json } from "@my-agent/core";
import * as v from "valibot";

export type Question =
	| { type: "noul"; instructions: string; criteria?: { true?: string; false?: string } }
	| { type: "choice"; instructions: string; criteria: Record<string, string> }
	| { type: "score"; instructions: string; criteria: readonly string[] };

export type Questions = Record<string, Question>;

export type State = { [key: string]: Json };

export type Decide = (state: State, questions: Questions) => Promise<Json>;

export type Run = (
	model: string,
	inputs: { state: State; questions: Questions },
	options: { gateway: { id: string } },
) => Promise<object>;

const JEV = "typesafe/jev";
const Reply = v.object({ result: v.object({ answers: Json }) });

export function jev(run: Run, gateway: string): Decide {
	return async (state, questions) => {
		const reply = await run(JEV, { state, questions }, { gateway: { id: gateway } });
		return v.parse(Reply, reply).result.answers;
	};
}

const probability = v.pipe(v.number(), v.minValue(0), v.maxValue(1));

export const noul = v.object({ type: v.literal("noul"), noul: probability });

export function choice<const K extends string>(options: readonly [K, ...K[]]) {
	return v.object({
		type: v.literal("choice"),
		choice: v.picklist(options),
		probabilities: v.pipe(
			v.record(v.string(), probability),
			v.rawTransform(({ dataset, addIssue, NEVER }) => {
				const ranked: { option: K; p: number }[] = [];
				for (const option of options) {
					const p = dataset.value[option];
					if (typeof p !== "number") {
						addIssue({ message: `Expected a probability for ${option}` });
						return NEVER;
					}
					ranked.push({ option, p });
				}
				return ranked.sort((a, b) => b.p - a.p);
			}),
		),
		confidence: probability,
	});
}

export function score(criteria: readonly string[]) {
	return v.object({
		type: v.literal("score"),
		score: v.pipe(v.number(), v.minValue(0), v.maxValue(criteria.length - 1)),
		probabilities: v.record(v.string(), probability),
		confidence: probability,
	});
}
