import { describe, expect, it } from "vite-plus/test";
import { newLedger, proactiveGate, type GateInput } from "../proactive";
import { contact, develop, newRelationship, stage } from "../relationship";
import { newUserModel, recordUserMessage, rezone, signals, usual } from "../user";

const DAY = 86_400_000;

describe("proactiveGate", () => {
	const lonely = { connection: 0.8, curiosity: 0.2, expression: 0.1 };
	const ledger = newLedger("d1");
	const gate = (over: Partial<GateInput>) =>
		proactiveGate({
			alertness: "awake",
			away: false,
			drives: lonely,
			chance: 0.2,
			ledger,
			day: "d1",
			roll: 0,
			...over,
		});

	it("phone away", () => {
		expect(gate({ away: true })).toMatchObject({ open: false, reason: "phone is away" });
	});

	it("strongest drive", () => {
		expect(gate({})).toMatchObject({ open: true, drive: "connection" });
	});

	it("closed", () => {
		expect(gate({ drives: { connection: 0.3, curiosity: 0.2, expression: 0.1 } }).open).toBe(false);
		expect(gate({ alertness: "sleepy" }).open).toBe(false);
		expect(gate({ ledger: { ...ledger, awaitingReply: true } }).open).toBe(false);
	});

	it("daily limit", () => {
		const full = { ...ledger, sentToday: 3 };
		expect(gate({ ledger: full })).toMatchObject({ open: false, reason: "daily limit reached" });
		expect(gate({ ledger: full, day: "d2" }).open).toBe(true);
	});

	it("misses", () => {
		let current = ledger;
		for (let i = 0; i < 7; i++) {
			const result = gate({ ledger: current, roll: 0.99 });
			expect(result.open).toBe(false);
			current = result.ledger;
		}
		expect(gate({ ledger: current, roll: 0.99 }).open).toBe(true);
	});
});

describe("relationship (social penetration)", () => {
	it("asymmetry", () => {
		const r = develop(
			newRelationship(0, { intimacy: 0.05, trust: 0.1 }),
			{ closer: 1, trust: 0.5 },
			"d1",
		);
		expect(r).toMatchObject({ intimacy: 0.08, trust: 0.115, reflected: "d1" });
		expect(develop(r, { closer: -1, trust: 0 }, "d2").intimacy).toBeCloseTo(0);
		expect(stage(r)).toBe("orientation");
	});

	it("cooling", () => {
		const r = { ...newRelationship(0, { intimacy: 0.05, trust: 0.1 }), intimacy: 0.5 };
		expect(contact(r, 5 * DAY).intimacy).toBe(0.5);
		expect(contact(r, 17 * DAY).intimacy).toBeCloseTo(0.48);
	});
});

describe("user behaviour signals", () => {
	it("signals", () => {
		let model = newUserModel(0, "Asia/Shanghai");
		expect(signals(model, { length: 1, localHour: 3 })).toEqual([]);
		for (let i = 0; i < 30; i++) model = recordUserMessage(model, 40, 21, i);
		expect(signals(model, { length: 40, localHour: 21 })).toEqual([]);
		expect(signals(model, { length: 5, localHour: 3 })).toEqual(["unusual_hour", "much_shorter"]);
		expect(signals(model, { length: 200, localHour: 21 })).toEqual(["much_longer"]);
		expect(signals(model, { length: 0, localHour: 21 })).toEqual([]);
		expect(recordUserMessage(model, 0, 21, 31).typicalLength).toBe(model.typicalLength);
	});

	it("his hours move with theirs timezone", () => {
		let model = newUserModel(0, "Asia/Shanghai");
		for (let i = 0; i < 30; i++) model = recordUserMessage(model, 40, 21, i);
		const moved = rezone(model, "Europe/London", Date.UTC(2026, 11, 8, 12));
		expect(moved.zone).toBe("Europe/London");
		expect(usual(moved, 13)).toBe(true);
		expect(usual(moved, 21)).toBe(false);
	});
});
