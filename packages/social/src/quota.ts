import { living } from "@my-agent/core";
import type { Act, Ledger } from "./ledger";
import { today } from "./limits";

export const ON_REQUEST =
	"In the middle of a chat, put out only what they ask for, the way they ask for it; that is on their word and never counts toward your one a day.";

export interface Quota {
	requested(): boolean;
	free(kinds: Act[]): boolean;
	spent(kinds: Act[], what: string): string | null;
}

export function createQuota(
	ledger: Ledger,
	answering: () => boolean,
	clock: () => number,
	timezone: string,
): Quota {
	const { day, time } = living(timezone);
	const free = (kinds: Act[]) => {
		const last = ledger.last(kinds);
		return last === null || !today(last, clock(), day);
	};
	return {
		requested: answering,
		free,
		spent(kinds, what) {
			const last = ledger.last(kinds);
			return last !== null && !free(kinds)
				? `you already ${what} on your own at ${time(last)}; one a day of your own. If they ask you to, you can`
				: null;
		},
	};
}
