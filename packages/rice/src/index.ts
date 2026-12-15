import { createGet, type Gateway } from "./gateway";
import type { Meter } from "./meter";
import { commandcode } from "./meters/commandcode";
import { deepseek } from "./meters/deepseek";
import { neurons, type Analytics } from "./meters/neurons";
import { opencode } from "./meters/opencode";

export { feel, hunger } from "./hunger";
export { report } from "./report";
export type { Gateway } from "./gateway";
export type { Meter } from "./meter";
export type { Analytics } from "./meters/neurons";

export interface RiceOptions {
	gateway: Gateway | null;
	analytics: Analytics;
	clock: () => number;
}

export function createRice({ gateway, analytics, clock }: RiceOptions): Meter[] {
	const paid = gateway === null ? [] : [createGet(gateway)];
	return [
		...paid.flatMap((get) => [deepseek(get), opencode(get), commandcode(get)]),
		neurons(analytics, clock),
	];
}
