import { describe, expect, it } from "vite-plus/test";
import { functionStack, parseCharacter, type CognitiveFunction } from "../character";
import { character, SOURCE } from "./fixture";

const STACKS: [CognitiveFunction, CognitiveFunction, CognitiveFunction[], string][] = [
	["Ni", "Fe", ["Ni", "Fe", "Ti", "Se"], "INFJ"],
	["Ne", "Fi", ["Ne", "Fi", "Te", "Si"], "ENFP"],
	["Ti", "Ne", ["Ti", "Ne", "Si", "Fe"], "INTP"],
	["Te", "Si", ["Te", "Si", "Ne", "Fi"], "ESTJ"],
	["Fi", "Se", ["Fi", "Se", "Ni", "Te"], "ISFP"],
];

describe("functionStack", () => {
	it.each(STACKS)("%s + %s", (dominant, auxiliary, stack, type) => {
		expect(functionStack(dominant, auxiliary)).toEqual({ stack, type });
	});

	it("rejects impossible pairs", () => {
		expect(() => functionStack("Ni", "Ne")).toThrow("one perceiving and one judging");
		expect(() => functionStack("Ni", "Fi")).toThrow("opposite attitudes");
	});
});

describe("parseCharacter", () => {
	it("parse", () => {
		expect(character).toMatchObject({
			name: "小满",
			type: "INFJ",
			stack: ["Ni", "Fe", "Ti", "Se"],
		});
		expect(character.identity).toBe("温柔、有点小迷糊的大学生。");
		expect(character.tendencies).toBe("- 对方难过时先陪着，不急着给建议。");
		expect(character.voice).toBe("- 短句，口语。");
	});

	it("states and profile", () => {
		expect(character.states).toEqual({ 困: "- 一两个字。" });
		expect(character.profile).toEqual([
			{ name: "猫", keys: ["小猫", "橘猫"], text: "- 养了一只橘猫叫豆豆。" },
		]);
		expect(() => parseCharacter(SOURCE.replace("### 困", "### 饿"))).toThrow("Unknown state 饿");
		expect(() => parseCharacter(SOURCE.replace("关键词：小猫、橘猫\n", ""))).toThrow("关键词");
	});

	it("invalid", () => {
		const broken = SOURCE.replace("N: 0.5", "N: 2").replace('"08:30"', '"8:30"');
		expect(() => parseCharacter(broken)).toThrow(
			/expected HH:MM\s+→ at schedule\.wake[\s\S]*at ocean\.N/,
		);
	});

	it("requires every section", () => {
		for (const name of ["Identity", "Tendencies", "Voice"])
			expect(() => parseCharacter(SOURCE.replace(`## ${name}`, "## Other"))).toThrow(`## ${name}`);
	});
});
