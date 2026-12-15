import * as v from "valibot";
import type { Get } from "../gateway";
import { FULL_PERCENT, LOW_BALANCE, type Meter, type Span, type Window } from "../meter";

const PROVIDER = "custom-commandcode-api";

const Limit = v.object({ used: v.number(), cap: v.number(), resetAt: v.number() });
const Credits = v.object({
	credits: v.nullish(
		v.object({
			monthlyCredits: v.number(),
			purchasedCredits: v.number(),
			freeCredits: v.number(),
		}),
		null,
	),
	windowLimits: v.nullable(
		v.object({
			limited: v.boolean(),
			fiveHour: v.nullish(Limit, null),
			weekly: v.nullish(Limit, null),
		}),
	),
});

export const commandcode = (get: Get): Meter => ({
	id: "commandcode",
	food: "Command Code",
	async check() {
		const data = await get(PROVIDER, "billing/credits");
		if (data === null) return null;
		const { credits, windowLimits } = v.parse(Credits, data);
		const total = credits
			? credits.monthlyCredits + credits.purchasedCredits + credits.freeCredits
			: 0;
		const limits: [Span, v.InferOutput<typeof Limit> | null][] =
			windowLimits && windowLimits.limited
				? [
						["fiveHour", windowLimits.fiveHour],
						["weekly", windowLimits.weekly],
					]
				: [];
		const windows: Window[] = limits.flatMap(([span, limit]) =>
			limit === null || limit.cap <= 0
				? []
				: [{ span, percent: Math.round((limit.used / limit.cap) * 100), resetAt: limit.resetAt }],
		);
		return {
			hungry: total < LOW_BALANCE || windows.some((w) => w.percent >= FULL_PERCENT),
			balance: `$${total.toFixed(2)}`,
			windows,
		};
	},
});
