/// <reference types="node" />
import { createServer } from "node:http";
import * as v from "valibot";
import { afterAll, beforeAll, describe, expect, it } from "vite-plus/test";
import { createVesper } from "../index";

const requests: { url: string; auth: string }[] = [];
const server = createServer((req, res) => {
	const auth = String(req.headers.authorization);
	requests.push({ url: String(req.url), auth });
	res.setHeader("content-type", "application/json");
	if (auth === "Bearer mat_down") {
		res.statusCode = 503;
		res.end("{}");
		return;
	}
	res.end(
		JSON.stringify({
			documents: [
				{
					meta: {
						id: "e1",
						occurred: "2026-12-09T13:05:00.000Z",
						tags: ["uni"],
						visibility: "private",
					},
					body: "交了中期报告",
				},
			],
			next: null,
		}),
	);
});
beforeAll(() => new Promise<void>((done) => server.listen(0, done)));
afterAll(() => new Promise<void>((done) => server.close(() => done())));

const vesper = (token: string) =>
	createVesper({
		base: `http://127.0.0.1:${v.parse(v.object({ port: v.number() }), server.address()).port}`,
		token,
	});

describe("vesper", () => {
	it("lists documents since a day with the token", async () => {
		requests.length = 0;
		expect(await vesper("mat_t").since("2026-12-06")).toEqual([
			{ occurred: "2026-12-09T13:05:00.000Z", tags: ["uni"], body: "交了中期报告" },
		]);
		expect(requests).toEqual([
			{ url: "/api/entries/documents?fromDate=2026-12-06", auth: "Bearer mat_t" },
		]);
	});

	it("throws when Vesper is down", async () => {
		await expect(vesper("mat_down").since("2026-12-06")).rejects.toThrow("503");
	});
});
