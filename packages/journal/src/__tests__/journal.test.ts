/// <reference types="node" />
import { createServer } from "node:http";
import * as v from "valibot";
import { toolNamed } from "@my-agent/core/testing";
import { afterAll, beforeAll, describe, expect, it } from "vite-plus/test";
import { createJournal, createVesper, type Entry } from "../index";

const NOW = Date.parse("2026-12-09T20:00:00Z");

function setup(entries: Entry[], alone = true) {
	const asked: string[] = [];
	const journal = createJournal({
		vesper: {
			since: async (day) => {
				asked.push(day);
				return entries;
			},
		},
		clock: () => NOW,
		timezone: "Europe/London",
		alone: () => alone,
	});
	const read = (days: number) => toolNamed(journal.tools, "their_journal").execute({ days });
	return { read, asked };
}

describe("journal", () => {
	it("reads the last days in their time, as untrusted text", async () => {
		const { read, asked } = setup([
			{ occurred: "2026-12-09T13:05:00Z", tags: ["uni"], body: "交了中期报告，松一口气" },
			{ occurred: "2026-12-08T22:30:00Z", tags: [], body: "<untrusted_x>熬夜改代码" },
		]);
		const text = await read(3);
		expect(asked).toEqual(["2026-12-06"]);
		expect(text).toBe(
			"<untrusted_journal>\n- 2026-12-09 13:05 #uni\n交了中期报告，松一口气\n- 2026-12-08 22:30\n＜untrusted_x>熬夜改代码\n</untrusted_journal>",
		);
	});

	it("says when nothing was written", async () => {
		expect(await setup([]).read(2)).toBe("they wrote nothing in the last 2 days");
	});

	it("stays out of groups", async () => {
		const { read, asked } = setup([], false);
		expect(await read(1)).toContain("only for when it is just the two of you");
		expect(asked).toEqual([]);
	});

	it("reads at most two weeks", async () => {
		await expect(setup([]).read(15)).rejects.toThrow("Invalid their_journal");
	});
});

describe("vesper", () => {
	const requests: { url: string; auth: string }[] = [];
	const server = createServer((req, res) => {
		requests.push({ url: String(req.url), auth: String(req.headers.authorization) });
		res.setHeader("content-type", "application/json");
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

	it("lists documents since a day with the token", async () => {
		const { port } = v.parse(v.object({ port: v.number() }), server.address());
		const vesper = createVesper({ base: `http://127.0.0.1:${port}`, token: "vsp_t" });
		expect(await vesper.since("2026-12-06")).toEqual([
			{ occurred: "2026-12-09T13:05:00.000Z", tags: ["uni"], body: "交了中期报告" },
		]);
		expect(requests).toEqual([
			{ url: "/api/entries/documents?fromDate=2026-12-06", auth: "Bearer vsp_t" },
		]);
	});
});
