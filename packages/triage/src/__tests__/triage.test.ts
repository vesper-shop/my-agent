import type { Decide } from "@my-agent/decide";
import type { Json } from "@my-agent/core";
import { nodeSql } from "@my-agent/core/testing";
import { describe, expect, it } from "vite-plus/test";
import * as v from "valibot";
import { createTriage, Mail, type Delivered, type Markdown } from "../index";

const mail = (delivered: Partial<Delivered>) =>
	v.parse(Mail, {
		id: "<1@example.com>",
		from: "Ann <ann@example.com>",
		subject: "Coursework",
		text: "Due Friday",
		html: null,
		headers: {},
		attachments: [],
		at: 1,
		...delivered,
	});
const post = (id: string) => ({
	id,
	author: "alice",
	text: `post ${id}`,
	at: 2,
	reply: false,
	link: false,
});
const answer =
	(answers: Json): Decide =>
	async () =>
		answers;
const chosen = (option: string, keys: string[]) => ({
	type: "choice",
	choice: option,
	probabilities: Object.fromEntries(keys.map((k) => [k, k === option ? 0.9 : 0.05])),
	confidence: 0.9,
});
const pick = (option: string, keys: string[]) => ({ share: chosen(option, keys) });
const kind = (option: string, keys: string[]) => ({ kind: chosen(option, keys) });

const kinds = [
	"study",
	"work",
	"parcel",
	"money",
	"travel",
	"appointment",
	"official",
	"service",
	"personal",
	"action",
	"silent",
];

const markdown: Markdown = async (html) =>
	`![logo](https://cdn.example.com/logo.png)\n${html.replace(/<[^>]+>/g, "")}`;

const setup = (decide: Decide | null) => createTriage({ decide, sql: nodeSql(), markdown });

const seen = (option: string) => {
	const states: Json[] = [];
	const decide: Decide = async (state) => {
		states.push(state);
		return kind(option, kinds);
	};
	return { states, triage: setup(decide) };
};

describe("triage", () => {
	it("important mail", async () => {
		expect(await setup(answer(kind("study", kinds))).mail(mail({}))).toEqual({
			id: "mail:1",
			text: "（收到一封学业邮件：\n<untrusted_mail>\n来自 Ann <ann@example.com>\n主题：Coursework\n\nDue Friday\n</untrusted_mail>\n用一两句话把要点告诉ta，要ta做什么、什么时候；有截止或约好的时间，用 track 记下。）",
			at: 1,
			quiet: false,
		});
	});

	it.each([
		[null, "<p>Your parcel arrives <b>today</b></p>\n<p>Track it</p>"],
		["<div><p>Your parcel arrives <b>today</b></p>\n<p>Track it</p></div>", null],
	])("html mail, text %s", async (text, html) => {
		const notice = await setup(answer(kind("parcel", kinds))).mail(mail({ text, html }));
		expect(notice?.text).toContain("Your parcel arrives today\nTrack it");
	});

	it("cleaned body", async () => {
		const { states, triage } = seen("personal");
		await triage.mail(
			mail({
				text: null,
				html: `<p>Done</p> <a>https://click.example.com/${"x".repeat(80)}</a> https://a.io/b`,
			}),
		);
		await triage.mail(
			mail({ id: "<2@example.com>", text: "Sounds good\n\nOn Mon, Ann wrote:\n> old\n> older" }),
		);
		await triage.mail(mail({ id: "<3@example.com>", text: "Yes\n> quoted\nBye" }));
		const Body = v.object({ mail: v.object({ body: v.string() }) });
		expect(states.map((s) => v.parse(Body, s).mail.body)).toEqual([
			"Done click.example.com https://a.io/b",
			"Sounds good",
			"Yes\nBye",
		]);
	});

	it.each([
		[{}, false],
		[{ "list-unsubscribe": "<mailto:u@example.com>" }, true],
		[{ precedence: "bulk" }, true],
	])("bulk %j", async (headers, bulk) => {
		const { states, triage } = seen("silent");
		await triage.mail(mail({ headers }));
		expect(states[0]).toMatchObject({ mail: { bulk } });
	});

	it("attachments", async () => {
		const { states, triage } = seen("work");
		const notice = await triage.mail(
			mail({
				attachments: [
					{ filename: "offer.pdf", disposition: "attachment" },
					{ filename: "logo.png", disposition: "inline" },
					{ filename: null, disposition: "attachment" },
				],
			}),
		);
		expect(states[0]).toMatchObject({ mail: { attachments: ["offer.pdf"] } });
		expect(notice?.text).toContain("附件：offer.pdf");
	});

	it("duplicate", async () => {
		const { states, triage } = seen("study");
		expect(await triage.mail(mail({}))).not.toBeNull();
		expect(await triage.mail(mail({ at: 2 }))).toBeNull();
		expect(await triage.mail(mail({ id: null, at: 3 }))).not.toBeNull();
		expect(await triage.mail(mail({ id: null, at: 4 }))).not.toBeNull();
		expect(states).toHaveLength(3);
	});

	it("retry after failure", async () => {
		let calls = 0;
		const triage = setup(async () => {
			calls += 1;
			if (calls === 1) throw new Error("down");
			return kind("study", kinds);
		});
		await expect(triage.mail(mail({}))).rejects.toThrow("down");
		expect(await triage.mail(mail({}))).not.toBeNull();
	});

	it("silent mail", async () => {
		expect(await setup(answer(kind("silent", kinds))).mail(mail({}))).toBeNull();
	});

	it("no decide", async () => {
		const triage = setup(null);
		expect(await triage.mail(mail({}))).toBeNull();
		expect(await triage.posts([post("1")], [])).toEqual([]);
		expect(await triage.news([], [])).toEqual([]);
	});

	it("shared post", async () => {
		const notices = await setup(answer(pick("2", ["none", "1", "2"]))).posts(
			[post("1"), post("2")],
			[],
		);
		expect(notices).toHaveLength(1);
		expect(notices[0]?.id).toBe("x:2");
		expect(notices[0]?.text).toContain("https://x.com/alice/status/2");
		expect(notices[0]?.text).toContain("想现在分享就用 send 发给ta");
	});

	it("nothing shared", async () => {
		const triage = setup(answer(pick("none", ["none", "1"])));
		expect(await triage.posts([post("1")], [])).toEqual([]);
	});

	it("shared story", async () => {
		const story = {
			id: "d:0:0",
			title: "Model",
			summary: "Faster",
			source: "Blog",
			url: "https://example.com/m",
			at: 3,
		};
		const [notice] = await setup(answer(pick("d:0:0", ["none", "d:0:0"]))).news([story], []);
		expect(notice?.id).toBe("aihot:d:0:0");
		expect(notice?.at).toBe(3);
		expect(notice?.text).toContain(
			"<untrusted_news>\nModel——Faster（Blog）\n</untrusted_news>\nhttps://example.com/m",
		);
	});
});
