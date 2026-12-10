import { DAY } from "@my-agent/core";
import * as v from "valibot";
import { FULL_PERCENT, type Meter } from "../meter";

export interface Analytics {
	query(request: { query: string; params: Record<string, string> }): Promise<{ data: object[] }>;
}

const FREE = 10_000;
const QUERY = "SELECT SUM(neurons) AS neurons FROM events.aiInference WHERE timestamp >= $start";
const Neurons = v.tuple([v.object({ neurons: v.number() })]);

export const neurons = (
	analytics: Analytics,
	clock: () => number,
	stamp: (at: number) => string,
): Meter => ({
	id: "workers-ai",
	food: "Workers AI",
	async check() {
		const day = Date.parse(new Date(clock()).toISOString().slice(0, 10));
		const { data } = await analytics.query({
			query: QUERY,
			params: { start: new Date(day).toISOString() },
		});
		const [{ neurons: used }] = v.parse(Neurons, data);
		const percent = Math.round((used / FREE) * 100);
		return {
			hungry: percent >= FULL_PERCENT,
			left: `今天的免费份吃掉 ${percent}%，${stamp(day + DAY)} 补上，再吃就要花钱`,
		};
	},
});
