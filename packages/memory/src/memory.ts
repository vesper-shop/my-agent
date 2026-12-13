import type { Decide } from "@my-agent/decide";
import type { Module, Sql } from "@my-agent/core";
import { createDiary, type Diary } from "./diary";
import { createDream, DREAM } from "./dream";
import { createLasting } from "./lasting";
import type { Nowledge, ThreadMessage } from "./nowledge";

export interface MemoryOptions {
	sql: Sql;
	clock: () => number;
	timezone: string;
	nowledge: Nowledge;
	source: string;
	decide: Decide | null;
}

export interface Memory extends Module {
	log(message: ThreadMessage): boolean;
	recent(limit: number): string[];
	spoke(since: number): boolean;
	recall(cue: string): Promise<void>;
	weigh(cue: string): Promise<void>;
	prompt(): Promise<string>;
	brief(): string;
	them(): Promise<string[]>;
	nightly(): Promise<string | null>;
	reminisce(): Diary | null;
}

export function createMemory(options: MemoryOptions): Memory {
	const { sql, clock, timezone, nowledge, source, decide } = options;
	const lasting = createLasting({ sql, clock, timezone, nowledge, decide });
	const diary = createDiary({ sql, clock, timezone, nowledge, source });
	const dream = createDream({ clock, timezone, nowledge, changed: lasting.changed });

	return {
		name: "memory",
		tools: [...lasting.tools, ...diary.tools, ...dream],
		log: diary.log,
		recent: diary.recent,
		spoke: diary.spoke,
		recall: lasting.recall,
		weigh: lasting.weigh,
		prompt: lasting.prompt,
		brief: lasting.brief,
		presence: null,
		them: lasting.them,
		async nightly() {
			const { days, week } = await diary.nightly();
			if (days === null && week === null) return null;
			return [
				"（该睡了。不要用 send，对方在睡觉。）",
				...(days === null ? [] : [days, DREAM]),
				...(week === null ? [] : [week]),
			].join("\n");
		},
		reminisce: diary.reminisce,
	};
}
