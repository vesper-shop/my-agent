import * as v from "valibot";
import { describe, expect, it } from "vite-plus/test";
import { tool } from "../index";

describe("tool", () => {
	const echo = tool("echo", "Echo", v.object({ text: v.string() }), async ({ text }) => text);

	it("parameters", () => {
		expect(echo.parameters).toMatchObject({
			type: "object",
			properties: { text: { type: "string" } },
			required: ["text"],
		});
	});

	it("execute", async () => {
		expect(await echo.execute({ text: "hi" })).toBe("hi");
	});

	it("invalid arguments", async () => {
		await expect(echo.execute({ text: 1 })).rejects.toThrow("Invalid echo arguments");
	});
});
