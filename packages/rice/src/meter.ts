export interface Meter {
	id: string;
	food: string;
	check(stamp: (at: number) => string): Promise<{ hungry: boolean; left: string }>;
}

export const LOW_BALANCE = 5;
export const FULL_PERCENT = 90;
export const shut = { hungry: true, left: "吃不上了，套餐可能过期了" };

export const eaten = (percent: number) => (percent >= 100 ? "吃光了" : `吃掉 ${percent}%`);
