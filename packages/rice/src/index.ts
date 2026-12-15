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
}

export function report(meters: Meter[], stamp: (at: number) => string): Promise<string[]> {
	return Promise.all(
		meters.map((meter) =>
			meter.check(stamp).then(
				(fed) => `${meter.food}：${fed.left}`,
				(error: Error) => `${meter.food}：查询失败（${error.message}）`,
			),
		),
	);
}

export function createRice({ gateway, analytics, clock }: RiceOptions): Meter[] {
	const paid = gateway === null ? [] : [createGet(gateway)];
	return [
		...paid.flatMap((get) => [deepseek(get), opencode(get), commandcode(get)]),
		neurons(analytics, clock),
	];
}
