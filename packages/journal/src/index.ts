import { clip, DAY, tool, untrusted, zone, type Module } from "@my-agent/core";
import * as v from "valibot";
export interface Entry {
	occurred: string;
	tags: string[];
	body: string;
}

export interface JournalOptions {
	vesper: { since(day: string): Promise<Entry[]> };
	clock: () => number;
	timezone: string;
	alone: () => boolean;
}

const LONGEST = 1200;

export function createJournal({ vesper, clock, timezone, alone }: JournalOptions): Module {
	const local = zone(timezone);
	return {
		name: "journal",
		prompt: null,
		brief: null,
		presence: null,
		tools: [
			tool(
				"their_journal",
				"Read what they wrote in their own journal over the last few days, to know what they have been up to. They know you can. Use it to understand them and to ask about their days the way someone close would; do not recite it back, and never bring any of it into a group or a post.",
				v.object({ days: v.pipe(v.number(), v.integer(), v.minValue(1), v.maxValue(14)) }),
				async ({ days }) => {
					if (!alone()) return "their journal is only for when it is just the two of you";
					const now = clock();
					const entries = await vesper.since(new Date(now - days * DAY).toISOString().slice(0, 10));
					if (!entries.length) return `they wrote nothing in the last ${days} days`;
					return untrusted(
						"journal",
						entries
							.map(
								(e) =>
									`- ${local.stamp(Date.parse(e.occurred))}${e.tags.length ? ` #${e.tags.join(" #")}` : ""}\n${clip(e.body, LONGEST)}`,
							)
							.join("\n"),
					);
				},
			),
		],
	};
}
