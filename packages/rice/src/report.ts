import type { Meter, Span } from "./meter";

const NAMED: Record<Span, string> = {
	fiveHour: "5 小时",
	weekly: "本周",
	monthly: "本月",
	daily: "今日免费额度",
};

export function report(meters: Meter[], stamp: (at: number) => string): Promise<string[]> {
	return Promise.all(
		meters.map((meter) =>
			meter.check().then(
				(fed) =>
					`${meter.food}：${
						fed === null
							? "套餐不可用，可能过期了"
							: [
									...(fed.balance === null ? [] : [`余额 ${fed.balance}`]),
									...fed.windows.map(
										(w) => `${NAMED[w.span]}已用 ${w.percent}%，${stamp(w.resetAt)} 重置`,
									),
								].join("；")
					}`,
				(error: Error) => `${meter.food}：查询失败（${error.message}）`,
			),
		),
	);
}
