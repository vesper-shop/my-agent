import { describe, expect, it } from "vite-plus/test";
import { nodeSql } from "@my-agent/core/testing";
import { createEvents } from "@my-agent/events";
import { createMemory, type Nowledge } from "@my-agent/memory";
import { migrated } from "#companion/migrate";

const OLD = [
	"CREATE TABLE events (id TEXT PRIMARY KEY, ref INTEGER, text TEXT NOT NULL, at INTEGER NOT NULL, user INTEGER NOT NULL CHECK (user IN (0, 1)), quiet INTEGER NOT NULL CHECK (quiet IN (0, 1)), chat TEXT)",
	"CREATE TABLE replying (id INTEGER PRIMARY KEY CHECK (id = 0), them INTEGER NOT NULL DEFAULT 0 CHECK (them IN (0, 1)), ref INTEGER)",
	"CREATE TABLE messages (id TEXT PRIMARY KEY, role TEXT NOT NULL CHECK (role IN ('user', 'assistant')), text TEXT NOT NULL, at INTEGER NOT NULL, day TEXT NOT NULL)",
	"CREATE TABLE diaries (day TEXT PRIMARY KEY, text TEXT NOT NULL, written_at INTEGER NOT NULL)",
	"CREATE TABLE weeks (start TEXT PRIMARY KEY, text TEXT NOT NULL, written_at INTEGER NOT NULL)",
	"CREATE TABLE memos (id INTEGER PRIMARY KEY, content TEXT NOT NULL, created_at INTEGER NOT NULL, expires_at INTEGER NOT NULL)",
	"INSERT INTO events VALUES ('telegram:1', 3, '在吗', 0, 1, 0, 'telegram:42')",
	"INSERT INTO messages VALUES ('telegram:1', 'user', '在吗', 0, '1970-01-01')",
	"INSERT INTO diaries VALUES ('1970-01-01', '第一天', 5)",
	"INSERT INTO weeks VALUES ('1969-12-29', '第一周', 5)",
	"INSERT INTO memos VALUES (1, '问问考试', 5, 9000000000000)",
];

const nowledge: Nowledge = {
	search: async () => [],
	labeled: async () => [],
	add: async () => {},
	revise: async () => {},
	supersede: async () => {},
	syncThread: async () => {},
	readThread: async () => "",
};

const transactionSync = (run: () => void) => run();

function open(sql: ReturnType<typeof nodeSql>) {
	migrated({ sql, transactionSync });
	const timezone = "Asia/Shanghai";
	return {
		events: createEvents({ sql, timezone, theirs: timezone }),
		memory: createMemory({ sql, timezone, nowledge, clock: () => 1, source: "test", decide: null }),
	};
}

const tables = (sql: ReturnType<typeof nodeSql>) =>
	["events", "replying", "messages", "diaries", "weeks", "memos"].map((table) =>
		sql
			.exec(`SELECT name FROM pragma_table_info('${table}') ORDER BY name`)
			.toArray()
			.map((c) => c.name),
	);

describe("migrate", () => {
	it("keeps the data", async () => {
		const sql = nodeSql();
		for (const statement of OLD) sql.exec(statement);
		open(sql);
		const { events, memory } = open(sql);
		const queued = events.queued("telegram:42");
		expect(queued ? queued.said : null).toBe("在吗");
		expect(memory.recent(5)).toEqual(["在吗"]);
		expect(await memory.prompt()).toContain("问问考试");
		expect(sql.exec("SELECT * FROM diaries").toArray()).toEqual([
			{ day: "1970-01-01", text: "第一天" },
		]);
		expect(sql.exec("SELECT * FROM weeks").toArray()).toEqual([{ start: "1969-12-29" }]);
		const fresh = nodeSql();
		open(fresh);
		expect(tables(sql)).toEqual(tables(fresh));
	});
});
