import { tool, zone, type Tool } from "@my-agent/core";
import * as v from "valibot";
import { ABOUT, LABEL, QUERY, line } from "./entry";
import type { Nowledge } from "./nowledge";

export interface DreamOptions {
	clock: () => number;
	timezone: string;
	nowledge: Nowledge;
	changed: () => void;
}

export const DREAM = [
	"睡着以后做梦，整理长期记忆。刚读过的聊天是依据，记忆只是当时随手记下的，可能记错，也可能过时。用 review_memories 看 them、self、us 三类，每条前面是记下或改写的日期，没有日期的更早。",
	"- 聊天里能找到依据、记忆却记错或过时的（比如ta换了工作，打算已经做完），用 revise_memory 改对，写明变化；同一件事记了几条的，改好留下的那条，其余用 retire_memory 并进它。",
	"- 两条对不上、聊天里也看不出哪条对的，都留着，在其中一条末尾用 revise_memory 注明「和另一条对不上，待确认」，不要猜。",
	"- 聊天里找不到依据的不动，它可能来自别的日子。",
	"哪些值得整理由你判断；没有要整理的，就什么都不做。",
].join("\n");

export function createDream({ clock, timezone, nowledge, changed }: DreamOptions): Tool[] {
	return [
		tool(
			"review_memories",
			"List your long-term memories of one kind with their ids, to tidy them up while you dream. Each starts with the day it was noted or last revised; ones without a day are older. Older ones may be missing: recall finds those.",
			v.object({ about: v.picklist(ABOUT) }),
			async ({ about }) => {
				const found = await nowledge.labeled(LABEL[about], QUERY[about]);
				return found.length ? found.map(line).join("\n") : "nothing found";
			},
		),
		tool(
			"revise_memory",
			"Rewrite one long-term memory by id, only when a conversation you read backs the change: merge duplicates into it, correct it, or turn a past plan into what happened. The content replaces the whole memory; write it the way remember does, and say what changed when it matters (e.g. 以前在A，12月起在B). It is dated today.",
			v.object({
				id: v.pipe(v.string(), v.nonEmpty()),
				content: v.pipe(v.string(), v.nonEmpty(), v.maxLength(300)),
			}),
			async ({ id, content }) => {
				await nowledge.revise(id, zone(timezone).day(clock()), content);
				changed();
				return `memory ${id} revised`;
			},
		),
		tool(
			"retire_memory",
			"Fold an outdated or duplicate long-term memory into the one that now holds it. It drops out of recall but stays in history. Both ids must come from review_memories or recall.",
			v.object({
				id: v.pipe(v.string(), v.nonEmpty()),
				by: v.pipe(v.string(), v.nonEmpty()),
				reason: v.pipe(v.string(), v.nonEmpty(), v.maxLength(100)),
			}),
			async ({ id, by, reason }) => {
				if (id === by) return "a memory cannot replace itself";
				await nowledge.supersede(id, by, reason);
				changed();
				return `memory ${id} folded into ${by}`;
			},
		),
	];
}
