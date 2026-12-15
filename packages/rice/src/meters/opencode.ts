import * as v from "valibot";
import type { Get } from "../gateway";
import { FULL_PERCENT, type Meter, type Span, type Window } from "../meter";

const PROVIDER = "custom-opencode";

const Limit = v.object({
	status: v.picklist(["ok", "rate-limited"]),
	percent: v.number(),
	resetsAt: v.string(),
});
const Usage = v.object({ usage: v.object({ rolling: Limit, weekly: Limit, monthly: Limit }) });

export const opencode = (get: Get): Meter => ({
	id: "opencode",
	food: "OpenCode",
	async check() {
		const data = await get(PROVIDER, "usage");
		if (data === null) return null;
		const { usage } = v.parse(Usage, data);
		const limits: [Span, v.InferOutput<typeof Limit>][] = [
			["fiveHour", usage.rolling],
			["weekly", usage.weekly],
			["monthly", usage.monthly],
		];
		const windows: Window[] = limits.map(([span, limit]) => ({
			span,
			percent: limit.status === "ok" ? limit.percent : 100,
			resetAt: Date.parse(limit.resetsAt),
		}));
		return {
			hungry: windows.some((w) => w.percent >= FULL_PERCENT),
			balance: null,
			windows,
		};
	},
});
