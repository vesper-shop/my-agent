import { describe, expect, it } from "vite-plus/test";
import { dynamicSection, since } from "../prompt";
import { newRelationship } from "../relationship";
import type { Pad } from "../traits";
import { newUserModel } from "../user";
import { character } from "./fixture";

const NOW = Date.UTC(2026, 11, 1, 6);
const CALM: Pad = { p: 0, a: 0, d: 0 };

const section = (fields: { grip: boolean; userConfidence: number; userState: Pad }) =>
	dynamicSection({
		character,
		now: NOW,
		mood: CALM,
		emotions: [],
		stress: 0,
		alertness: "awake",
		mode: "reflective",
		tendency: null,
		drives: { connection: 0.2, curiosity: 0.2, expression: 0.2 },
		relationship: newRelationship(NOW, character.bond),
		user: newUserModel(NOW, "Asia/Shanghai"),
		crisis: false,
		signals: [],
		unread: false,
		...fields,
	});

describe("prompt", () => {
	it("says how long ago in minutes, hours or days", () => {
		expect(since(5 * 60_000)).toBe("5 分钟");
		expect(since(3 * 3_600_000)).toBe("3 小时");
		expect(since(3 * 86_400_000)).toBe("3 天");
	});

	it("shows a gripped persona and a faintly sensed user", () => {
		const text = section({
			grip: true,
			userConfidence: 0.4,
			userState: { p: -0.6, a: 0.5, d: -0.4 },
		});
		expect(text).toContain("又累又低落，不太像平时的自己");
		expect(text).toContain("- 你隐约觉得对方最近");
	});

	it("leaves out the mind section when nothing stands out", () => {
		const text = section({ grip: false, userConfidence: 0, userState: CALM });
		expect(text).not.toContain("## 心里");
		expect(text).toContain("## 对方");
	});
});
