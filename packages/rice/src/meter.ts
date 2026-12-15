export type Span = "fiveHour" | "weekly" | "monthly" | "daily";

export interface Window {
	span: Span;
	percent: number;
	resetAt: number;
}

export interface Fed {
	hungry: boolean;
	balance: string | null;
	windows: Window[];
}

export interface Meter {
	id: string;
	food: string;
	check(): Promise<Fed | null>;
}

export const LOW_BALANCE = 5;
export const FULL_PERCENT = 90;
