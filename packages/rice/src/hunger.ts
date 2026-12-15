import type { Meter, Span, Window } from "./meter";

const SAID: Record<Span, string> = {
	fiveHour: "这五小时",
	weekly: "这周",
	monthly: "这个月",
	daily: "今天的免费份",
};

export const hunger = (food: string, left: string) =>
	`（你饿了：${food} 饭饭${left}。这是你自己身体的感觉，和心情无关：像人饿了那样，找个合适的时候提一句，比如「${food} 饭饭不够了，有点饿」，说过一次就不用再说；别提工具、余额、额度这些词。）`;

export async function feel(
	meter: Meter,
	stamp: (at: number) => string,
): Promise<{ hungry: boolean; left: string }> {
	const fed = await meter.check();
	if (fed === null) return { hungry: true, left: "吃不上了，套餐可能过期了" };
	const busiest = fed.windows.reduce<Window | null>(
		(top, w) => (top === null || w.percent > top.percent ? w : top),
		null,
	);
	const left = [
		...(fed.balance === null ? [] : [`还剩 ${fed.balance}`]),
		...(busiest === null
			? []
			: [
					`${SAID[busiest.span]}${busiest.percent >= 100 ? "吃光了" : `吃掉 ${busiest.percent}%`}，${stamp(busiest.resetAt)} 才补上`,
				]),
	].join("，");
	return { hungry: fed.hungry, left };
}
