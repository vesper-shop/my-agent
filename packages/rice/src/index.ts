import { zone } from "@my-agent/core";
import { createGet, type Gateway } from "./gateway";
import type { Meter } from "./meter";
import { commandcode } from "./meters/commandcode";
import { deepseek } from "./meters/deepseek";
import { neurons, type Analytics } from "./meters/neurons";
import { opencode } from "./meters/opencode";

export { hunger } from "./hunger";
export type { Meter } from "./meter";
export type { Analytics } from "./meters/neurons";

export interface RiceOptions {
	gateway: Gateway | null;
	analytics: Analytics;
	clock: () => number;
	timezone: string;
}

export function createRice({ gateway, analytics, clock, timezone }: RiceOptions): Meter[] {
	const { stamp } = zone(timezone);
	const paid = gateway === null ? [] : [createGet(gateway)];
	return [
		...paid.flatMap((get) => [deepseek(get), opencode(get, stamp), commandcode(get, stamp)]),
		neurons(analytics, clock, stamp),
	];
}
