import { zone } from "@my-agent/core";
import { createGet, type Gateway } from "./gateway";
import type { Meter } from "./meter";
import { commandcode } from "./meters/commandcode";
import { deepseek } from "./meters/deepseek";
import { neurons, type Analytics } from "./meters/neurons";
import { opencode } from "./meters/opencode";

export { hunger } from "./hunger";
export type { Gateway } from "./gateway";
export type { Meter } from "./meter";
export type { Analytics } from "./meters/neurons";

export interface RiceOptions {
	gateway: Gateway | null;
	analytics: Analytics;
	clock: () => number;
	timezone: string;
}

export function report(meters: Meter[]): Promise<string[]> {
	return Promise.all(
		meters.map((meter) =>
			meter.check().then(
				(fed) => `${meter.food}：${fed.left}`,
				(error: Error) => `${meter.food}：查询失败（${error.message}）`,
			),
		),
	);
}

export function createRice({ gateway, analytics, clock, timezone }: RiceOptions): Meter[] {
	const { stamp } = zone(timezone);
	const paid = gateway === null ? [] : [createGet(gateway)];
	return [
		...paid.flatMap((get) => [deepseek(get), opencode(get, stamp), commandcode(get, stamp)]),
		neurons(analytics, clock, stamp),
	];
}
