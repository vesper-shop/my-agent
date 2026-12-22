export const MINUTE = 60_000;
export const HOUR = 60 * MINUTE;
export const DAY = 24 * HOUR;

export interface Zone {
	day: (at: number) => string;
	clock: (at: number) => string;
	minutes: (at: number) => number;
	date: (at: number) => string;
	time: (at: number) => string;
	stamp: (at: number) => string;
}

export function minutesOf(clock: string): number {
	const match = /^([01]\d|2[0-3]):([0-5]\d)$/.exec(clock);
	if (!match) throw new Error(`Expected HH:MM, got ${clock}`);
	return Number(match[1]) * 60 + Number(match[2]);
}

export const DAWN = 4 * 60;

export const sinceDawn = (clock: string) => (minutesOf(clock) - DAWN + 1440) % 1440;

const zones = new Map<string, Zone>();

export function zone(timezone: string): Zone {
	const cached = zones.get(timezone);
	if (cached) return cached;
	const day = new Intl.DateTimeFormat("en-CA", { timeZone: timezone });
	const clock = new Intl.DateTimeFormat("en-GB", {
		timeZone: timezone,
		hour: "2-digit",
		minute: "2-digit",
		hourCycle: "h23",
	});
	const date = new Intl.DateTimeFormat("zh-CN", { timeZone: timezone, dateStyle: "full" });
	const time = new Intl.DateTimeFormat("zh-CN", {
		timeZone: timezone,
		dateStyle: "full",
		timeStyle: "short",
	});
	const stamp = new Intl.DateTimeFormat("sv-SE", {
		timeZone: timezone,
		dateStyle: "short",
		timeStyle: "short",
	});
	const created: Zone = {
		day: (at) => day.format(at),
		clock: (at) => clock.format(at),
		minutes: (at) => minutesOf(clock.format(at)),
		date: (at) => date.format(at),
		time: (at) => time.format(at),
		stamp: (at) => stamp.format(at),
	};
	zones.set(timezone, created);
	return created;
}

export function living(timezone: string): Zone {
	const local = zone(timezone);
	return {
		...local,
		day: (at) => local.day(at - DAWN * MINUTE),
		minutes: (at) => sinceDawn(local.clock(at)),
	};
}
