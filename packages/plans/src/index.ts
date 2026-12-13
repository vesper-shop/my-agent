import type { Module, Sql } from "@my-agent/core";
import type { Decide } from "@my-agent/decide";
import { createTheirs } from "./theirs";
import { createMine } from "./mine";

export interface PlansOptions {
	sql: Sql;
	clock: () => number;
	timezone: string;
	theirs: string;
	decide: Decide | null;
	wake: (at: number | null) => Promise<void>;
}

export interface Plans extends Module {
	weigh(said: string): Promise<void>;
	brief(): string;
	due(): Promise<string | null>;
}

export function createPlans({ sql, clock, timezone, theirs, decide, wake }: PlansOptions): Plans {
	const changed = async () => {
		const times = [mine.next(), agenda.next()].filter((t) => t !== null);
		await wake(times.length ? Math.min(...times) : null);
	};
	const mine = createMine({ sql, clock, timezone, theirs, changed });
	const agenda = createTheirs({ sql, clock, timezone: theirs, decide, changed });
	return {
		name: "plans",
		tools: [...mine.tools, ...agenda.tools],
		weigh: (said) => agenda.weigh(said),
		prompt: null,
		brief: () => agenda.brief(),
		presence: null,
		async due() {
			const now = clock();
			const due = [mine.due(now), agenda.due(now)].filter((text) => text !== null);
			await changed();
			return due.length ? due.join("\n\n") : null;
		},
	};
}
