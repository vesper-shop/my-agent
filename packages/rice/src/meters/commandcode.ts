import * as v from "valibot";
import type { Get } from "../gateway";
import { eaten, FULL_PERCENT, LOW_BALANCE, shut, type Meter } from "../meter";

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

interface Busy {
	name: string;
	percent: number;
	resetAt: number;
}

export const commandcode = (get: Get, stamp: (at: number) => string): Meter => ({
	id: "commandcode",
	food: "Command Code",
	async check() {
		const data = await get(PROVIDER, "billing/credits");
		if (data === null) return shut;
		const { credits, windowLimits } = v.parse(Credits, data);
		const total = credits
			? credits.monthlyCredits + credits.purchasedCredits + credits.freeCredits
			: 0;
		const limits =
			windowLimits && windowLimits.limited
				? [
						{ name: "这五小时", limit: windowLimits.fiveHour },
						{ name: "这周", limit: windowLimits.weekly },
					]
				: [];
		const busiest = limits.reduce<Busy | null>((top, { name, limit }) => {
			if (limit === null || limit.cap <= 0) return top;
			const percent = Math.round((limit.used / limit.cap) * 100);
			return top === null || percent > top.percent
				? { name, percent, resetAt: limit.resetAt }
				: top;
		}, null);
		const left = `还剩 $${total.toFixed(2)}`;
		return {
			hungry: total < LOW_BALANCE || (busiest !== null && busiest.percent >= FULL_PERCENT),
			left: busiest
				? `${left}，${busiest.name}${eaten(busiest.percent)}，${stamp(busiest.resetAt)} 才补上`
				: left,
		};
	},
});
