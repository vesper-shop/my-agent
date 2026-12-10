import * as v from "valibot";
import type { Get } from "../gateway";
import { FULL_PERCENT, shut, type Meter } from "../meter";

const PROVIDER = "custom-opencode";

const Window = v.object({
	status: v.picklist(["ok", "rate-limited"]),
	percent: v.number(),
	resetsAt: v.string(),
});
const Usage = v.object({ usage: v.object({ rolling: Window, weekly: Window, monthly: Window }) });

export const opencode = (get: Get, stamp: (at: number) => string): Meter => ({
	id: "opencode",
	food: "OpenCode",
	async check() {
		const data = await get(PROVIDER, "usage");
		if (data === null) return shut;
		const { usage } = v.parse(Usage, data);
		const windows: [string, v.InferOutput<typeof Window>][] = [
			["这五小时", usage.rolling],
			["这周", usage.weekly],
			["这个月", usage.monthly],
		];
		const [name, meter] = windows.reduce((a, b) => (b[1].percent > a[1].percent ? b : a));
		const eaten = meter.status === "ok" ? `吃掉 ${meter.percent}%` : "吃光了";
		return {
			hungry: meter.status === "rate-limited" || meter.percent >= FULL_PERCENT,
			left: `${name}${eaten}，${stamp(Date.parse(meter.resetsAt))} 才补上`,
		};
	},
});
