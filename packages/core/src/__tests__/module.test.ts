import { describe, expect, it } from "vite-plus/test";
import { presence, type Module } from "../index";

const module = (name: string, shown: Module["presence"]): Module => ({
	name,
	tools: [],
	prompt: null,
	brief: null,
	presence: shown,
});

describe("presence", () => {
	it("keys what each module shows by its name and skips the rest", () => {
		expect(presence([module("life", () => ({ doing: null })), module("memory", null)])).toEqual({
			life: { doing: null },
		});
	});
});
