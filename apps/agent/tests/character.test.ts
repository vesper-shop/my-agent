import { parseCharacter } from "@my-agent/persona";
import { describe, expect, it } from "vite-plus/test";
import character from "#companion/character.md?raw";

describe("character", () => {
	it("parses", () => {
		expect(parseCharacter(character)).toMatchObject({ name: "柒夜", type: "ENFP" });
	});
});
