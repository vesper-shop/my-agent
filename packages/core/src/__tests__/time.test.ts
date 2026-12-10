import { describe, expect, it } from "vite-plus/test";
import { clip, minutesOf, zone } from "../index";

describe("time", () => {
	it("zone", () => {
		const shanghai = zone("Asia/Shanghai");
		const at = Date.UTC(2026, 11, 7, 16, 5);
		expect(shanghai.day(at)).toBe("2026-12-08");
		expect(shanghai.clock(at)).toBe("00:05");
		expect(shanghai.minutes(at)).toBe(5);
		expect(shanghai.time(at)).toBe("2026年12月8日星期二 00:05");
		expect(shanghai.date(at)).toBe("2026年12月8日星期二");
		expect(zone("Asia/Shanghai")).toBe(shanghai);
	});

	it("minutesOf", () => {
		expect(minutesOf("09:30")).toBe(570);
		expect(() => minutesOf("9:30")).toThrow("HH:MM");
	});

	it("clip", () => {
		expect(clip("abcdef", 3)).toBe("abc…");
		expect(clip("abc", 3)).toBe("abc");
	});
});
