import { nodeSql } from "@my-agent/core/testing";
import { describe, expect, it } from "vite-plus/test";
import { createEvents, stamper } from "../index";

const AT = Date.UTC(2026, 11, 7, 12, 28);

function setup() {
	const sql = nodeSql();
	return createEvents({ sql, timezone: "Asia/Shanghai", theirs: "Asia/Shanghai" });
}

describe("stamper", () => {
	it("local time", () => {
		const stamp = stamper("Asia/Shanghai", "Asia/Shanghai");
		expect(stamp(AT, null)).toBe("[2026/12/7周一 20:28]");
		expect(stamp(AT, 12)).toBe("[#12 2026/12/7周一 20:28]");
	});

	it("his time too", () => {
		expect(stamper("Asia/Shanghai", "Europe/London")(AT, 12)).toBe(
			"[#12 2026/12/7周一 20:28，ta那边 12/7周一 12:28]",
		);
	});
});

describe("events", () => {
	it("queue", () => {
		const events = setup();
		expect(events.queued(null)).toBeNull();
		events.push({
			chat: null,
			id: "x:1",
			text: "（刷到推）",
			at: AT + 60_000,
			ref: null,
			user: false,
			quiet: false,
		});
		events.push({
			chat: null,
			id: "telegram:1",
			text: "在吗",
			at: AT,
			ref: 3,
			user: true,
			quiet: false,
		});
		events.push({
			chat: null,
			id: "telegram:1",
			text: "在吗",
			at: AT,
			ref: 3,
			user: true,
			quiet: false,
		});
		expect(events.queued(null)).toEqual({
			chat: null,
			ids: ["telegram:1", "x:1"],
			input: "[#3 2026/12/7周一 20:28] 在吗\n[2026/12/7周一 20:29] （刷到推）",
			said: "在吗",
		});
		events.done(["telegram:1"], false);
		events.done(["x:1"], false);
		expect(events.queued(null)).toBeNull();
	});

	it("per chat", () => {
		const events = setup();
		const user = { ref: 1, user: true, quiet: false };
		events.push({ ...user, chat: "telegram:-100", id: "telegram:1", text: "群里", at: AT });
		events.push({ ...user, chat: "telegram:42", id: "telegram:2", text: "私聊", at: AT + 1 });
		events.push({ ...user, chat: null, id: "mail:1", text: "（邮件）", at: AT + 2, user: false });
		expect(events.queued("telegram:42")).toMatchObject({
			chat: "telegram:-100",
			ids: ["telegram:1"],
		});
		events.done(["telegram:1"], false);
		expect(events.queued("telegram:42")).toMatchObject({
			chat: "telegram:42",
			ids: ["telegram:2", "mail:1"],
		});
	});

	it("answering: the run takes in their message", () => {
		const events = setup();
		events.push({
			chat: null,
			id: "x:1",
			text: "（刷到推）",
			at: AT,
			ref: null,
			user: false,
			quiet: false,
		});
		events.push({
			chat: null,
			id: "telegram:1",
			text: "发吧",
			at: AT,
			ref: 3,
			user: true,
			quiet: false,
		});
		events.done(["x:1"], false);
		expect(events.answering()).toBe(false);
		events.done(["telegram:1"], false);
		expect(events.answering()).toBe(true);
		events.settle();
		expect(events.answering()).toBe(false);
	});

	it("a new run forgets a run that ended without settling", () => {
		const events = setup();
		events.push({
			chat: null,
			id: "telegram:1",
			text: "在吗",
			at: AT,
			ref: 3,
			user: true,
			quiet: false,
		});
		events.done(["telegram:1"], true);
		events.push({
			chat: null,
			id: "share:1",
			text: "（今天还没自己发过帖）",
			at: AT,
			ref: null,
			user: false,
			quiet: false,
		});
		events.done(["share:1"], true);
		expect(events.answering()).toBe(false);
	});

	it("adds quiet to an old queue", () => {
		const sql = nodeSql();
		sql.exec(
			"CREATE TABLE events (id TEXT PRIMARY KEY, ref INTEGER, text TEXT NOT NULL, at INTEGER NOT NULL, user INTEGER NOT NULL CHECK (user IN (0, 1)))",
		);
		sql.exec(
			"INSERT INTO events (id, ref, text, at, user) VALUES ('mail:1', NULL, '（邮件）', ?, 0)",
			AT,
		);
		const events = createEvents({ sql, timezone: "Asia/Shanghai", theirs: "Asia/Shanghai" });
		expect(events.queued(null)?.ids).toEqual(["mail:1"]);
		events.done(["mail:1"], false);
		expect(events.answering()).toBe(false);
	});

	it("keeps an old reply with ref", () => {
		const sql = nodeSql();
		sql.exec(
			"CREATE TABLE replying (id INTEGER PRIMARY KEY CHECK (id = 0), them INTEGER NOT NULL DEFAULT 0 CHECK (them IN (0, 1)), ref INTEGER)",
		);
		const events = createEvents({ sql, timezone: "Asia/Shanghai", theirs: "Asia/Shanghai" });
		events.push({
			chat: null,
			id: "telegram:1",
			text: "在吗",
			at: AT,
			ref: 3,
			user: true,
			quiet: false,
		});
		events.done(["telegram:1"], true);
		expect(events.answering()).toBe(true);
	});
});
