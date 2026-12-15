import * as v from "valibot";
import type { Get } from "../gateway";
import { LOW_BALANCE, type Meter } from "../meter";

const Balance = v.object({
	is_available: v.boolean(),
	balance_infos: v.array(v.object({ currency: v.string(), total_balance: v.string() })),
});

export const deepseek = (get: Get): Meter => ({
	id: "deepseek",
	food: "DeepSeek",
	async check() {
		const data = await get("deepseek", "user/balance");
		if (data === null) return null;
		const balance = v.parse(Balance, data);
		return {
			hungry:
				!balance.is_available ||
				balance.balance_infos.every((b) => Number(b.total_balance) < LOW_BALANCE),
			balance: balance.balance_infos.map((b) => `${b.total_balance} ${b.currency}`).join("、"),
			windows: [],
		};
	},
});
