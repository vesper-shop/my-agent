import { describe, expect, it } from "vite-plus/test";
import { sharing } from "#companion/rhythm";

describe("share", () => {
	it("picks a time between 10:00 and 22:00 that changes with the day", () => {
		const days = Array.from({ length: 30 }, (_, i) => `2026-12-${String(i + 1).padStart(2, "0")}`);
		const times = days.map(sharing);
		for (const t of times) {
			expect(t).toBeGreaterThanOrEqual(10 * 60);
			expect(t).toBeLessThan(22 * 60);
		}
		expect(new Set(times).size).toBeGreaterThan(20);
		expect(sharing("2026-12-09")).toBe(sharing("2026-12-09"));
	});
});
