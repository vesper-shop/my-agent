import { describe, expect, it } from "vite-plus/test";
import { markdown, type Convert } from "#companion/markdown";

const answer =
	(format: "markdown" | "error"): Convert =>
	async (file) =>
		format === "error"
			? { id: "1", name: file.name, mimeType: "text/html", format, error: "bad html" }
			: {
					id: "1",
					name: file.name,
					mimeType: "text/html",
					format,
					tokens: 3,
					data: `# ${await file.blob.text()}`,
				};

describe("markdown", () => {
	it("converts", async () => {
		expect(await markdown(answer("markdown"), "<h1>hi</h1>")).toBe("# <h1>hi</h1>");
	});

	it("fails", async () => {
		await expect(markdown(answer("error"), "<p>")).rejects.toThrow(
			"Markdown conversion failed: bad html",
		);
	});
});
