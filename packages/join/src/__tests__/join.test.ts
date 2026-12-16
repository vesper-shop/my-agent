import { describe, expect, it } from "vite-plus/test";
import { nodeSql } from "@my-agent/core/testing";
import type { Notice } from "@my-agent/events";
import { createJoin, handleOf, notice, NOW, ODD, WHY, type Account } from "../index";

interface Known {
	handle: string;
	account: Account;
	odd: number;
}

function setup(known: Known[]) {
	const said: string[] = [];
	const approved: string[] = [];
	const vetted: string[] = [];
	const listed: string[] = [];
	const heard: string[] = [];
	const told: Notice[] = [];
	const kicked: string[] = [];
	const refusing = { times: 0 };
	const blocked = new Set<string>();
	const sql = nodeSql();
	const join = createJoin({
		sql,
		self: { name: "柒夜", voice: "短句。" },
		talk: async (system, chat) => {
			heard.push(chat);
			const last = /对方：.*\n<\/untrusted_chat>$/.exec(chat);
			const handle = last ? handleOf(last[0]) : null;
			return { text: system.slice(system.lastIndexOf("现在：") + 3), handle };
		},
		send: async (user, text) => {
			if (blocked.has(user)) throw new Error("Forbidden: bot can't initiate conversation");
			said.push(`${user} ${text}`);
		},
		approve: async (chat, user) => {
			listed.push(join.list(""));
			if (refusing.times > 0) {
				refusing.times -= 1;
				throw new Error("Telegram is down");
			}
			approved.push(`${chat} ${user}`);
		},
		kick: async (chat, user) => {
			kicked.push(`${chat} ${user}`);
		},
		account: async (handle) => {
			const found = known.find((k) => k.handle === handle.toLowerCase());
			return found ? found.account : null;
		},
		decide: async (state) => {
			const found = known.find((k) => JSON.stringify(state).includes(`"handle":"${k.handle}"`));
			if (!found) throw new Error("Decided on an unknown account");
			return { odd: { type: "noul", noul: found.odd } };
		},
		vet: async (user, handle) => {
			vetted.push(`${user} ${handle}`);
		},
		tell: async (notice) => {
			told.push(notice);
		},
		clock: () => 0,
	});
	const lines = () => sql.exec("SELECT 1 FROM join_lines").toArray().length;
	return { join, said, approved, vetted, listed, heard, told, refusing, blocked, lines, kicked };
}

const quiet = { bio: null, posts: [], follows: [] };
const ALICE: Known = { handle: "alice", account: { followed: true, ...quiet }, odd: 1 };
const BOB: Known = { handle: "bob", account: { followed: false, ...quiet }, odd: ODD - 0.1 };
const CAROL: Known = { handle: "carol", account: { followed: false, ...quiet }, odd: ODD };

describe("join", () => {
	it("handle", () => {
		expect(handleOf("@alice")).toBe("alice");
		expect(handleOf("我的是 https://x.com/alice_2 哦")).toBe("alice_2");
		expect(handleOf("twitter.com/Alice")).toBe("Alice");
		expect(handleOf(" alice ")).toBe("alice");
		expect(handleOf("我没有推特")).toBeNull();
	});

	it("approves a linked handle", async () => {
		const { join, said, approved, vetted } = setup([ALICE]);
		await join.request({ user: "1", chat: "-100", name: "A" });
		await join.reply("1", "@alice");
		expect(vetted).toEqual(["1 alice"]);
		await join.check("1", "alice");
		expect(approved).toEqual(["-100 1"]);
		expect(said).toEqual([`1 ${NOW.open}`, `1 ${NOW.reply(1)}`, `1 ${NOW.welcome}`]);
		await join.reply("1", "@alice");
		expect(vetted).toHaveLength(1);
	});

	it("talks over the whole chat, then forgets it", async () => {
		const { join, heard, lines } = setup([ALICE]);
		await join.request({ user: "1", chat: "-100", name: "A" });
		await join.reply("1", "你是谁呀");
		await join.reply("1", "@alice");
		expect(heard[2]).toBe(
			`<untrusted_chat>\n你：${NOW.open}\n对方：你是谁呀\n你：${NOW.reply(1)}\n对方：@alice\n</untrusted_chat>`,
		);
		expect(lines()).toBe(5);
		await join.failed("1");
		expect(lines()).toBe(0);
	});

	it("clicking the link again does not start over", async () => {
		const { join, said, told } = setup([]);
		await join.request({ user: "1", chat: "-100", name: "A" });
		await join.reply("1", "你好");
		await join.request({ user: "1", chat: "-100", name: "A" });
		expect(said).toHaveLength(2);
		await join.reply("1", "嗯");
		await join.reply("1", "就是我");
		await join.request({ user: "1", chat: "-100", name: "A" });
		await join.reply("1", "@alice");
		expect(said).toHaveLength(4);
		expect(told).toHaveLength(1);
	});

	it("writes the member before approving", async () => {
		const { join, said, approved, listed, refusing } = setup([ALICE]);
		await join.request({ user: "1", chat: "-100", name: "A" });
		await join.reply("1", "@alice");
		refusing.times = 1;
		await expect(join.check("1", "alice")).rejects.toThrow("Telegram is down");
		expect(listed).toEqual(["已通过｜A（1） x.com/alice"]);
		await join.failed("1");
		await join.check("1", "alice");
		expect(approved).toEqual(["-100 1"]);
		expect(said.at(-1)).toBe(`1 ${NOW.welcome}`);
	});

	it("a lookup that keeps failing goes to the owner", async () => {
		const { join, said, told } = setup([]);
		await join.request({ user: "1", chat: "-100", name: "A" });
		await join.reply("1", "@alice");
		await join.failed("1");
		expect(said.at(-1)).toBe(`1 ${NOW.reply(1)}`);
		expect(told).toEqual([
			{
				id: "join:1",
				text: notice({ user: "1", name: "A", handle: "alice" }, WHY.broken),
				at: 0,
				quiet: false,
			},
		]);
		expect(join.list("")).toBe("待人工｜A（1） x.com/alice");
	});

	it("holds after three replies", async () => {
		const { join, said, approved, told } = setup([]);
		await join.request({ user: "1", chat: "-100", name: "A" });
		await join.reply("1", "你好");
		await join.reply("1", "@nobody");
		await join.check("1", "nobody");
		await join.reply("1", "@ghost");
		await join.check("1", "ghost");
		expect(said.slice(2)).toEqual([
			`1 ${NOW.reply(2)}`,
			`1 ${NOW.missing("nobody")}`,
			`1 ${NOW.reply(3)}`,
			`1 ${NOW.held}`,
		]);
		expect(told).toEqual([
			{
				id: "join:1",
				text: notice({ user: "1", name: "A", handle: "ghost" }, WHY.unmatched),
				at: 0,
				quiet: false,
			},
		]);
		await join.reply("1", "@alice");
		expect(said).toHaveLength(6);
		expect(approved).toEqual([]);
	});

	it("tells the owner the handle they gave before going quiet", async () => {
		const { join, told } = setup([]);
		await join.request({ user: "1", chat: "-100", name: "A" });
		await join.reply("1", "@yiming9876");
		await join.check("1", "yiming9876");
		for (const text of ["没有啊", "没有啊"]) await join.reply("1", text);
		expect(told).toEqual([
			{
				id: "join:1",
				text: notice({ user: "1", name: "A", handle: "yiming9876" }, WHY.unmatched),
				at: 0,
				quiet: false,
			},
		]);
		expect(told.map((n) => n.text)).toEqual([expect.stringContaining("A（1） x.com/yiming9876")]);
	});

	it("tells the owner when the applicant cannot be messaged", async () => {
		const { join, told, blocked } = setup([]);
		blocked.add("1");
		await expect(join.request({ user: "1", chat: "-100", name: "A" })).rejects.toThrow("Forbidden");
		await join.failed("1");
		expect(told).toEqual([
			{
				id: "join:1",
				text: notice({ user: "1", name: "A", handle: null }, WHY.broken),
				at: 0,
				quiet: false,
			},
		]);
		expect(join.list("")).toBe("待人工｜A（1）");
	});

	it("the last reply without a handle ends the chat", async () => {
		const { join, said, told } = setup([]);
		await join.request({ user: "1", chat: "-100", name: "A" });
		for (const text of ["你好", "嗯", "就是我"]) await join.reply("1", text);
		expect(said.at(-1)).toBe(`1 ${NOW.reply(3)}`);
		expect(told).toEqual([
			{
				id: "join:1",
				text: notice({ user: "1", name: "A", handle: null }, WHY.unmatched),
				at: 0,
				quiet: false,
			},
		]);
		expect(join.list("")).toBe("待人工｜A（1）");
	});

	it("one X account per member", async () => {
		const { join, said, approved, told } = setup([ALICE]);
		await join.request({ user: "1", chat: "-100", name: "A" });
		await join.reply("1", "@alice");
		await join.check("1", "alice");
		await join.request({ user: "2", chat: "-100", name: "B" });
		await join.reply("2", "@alice");
		await join.check("2", "alice");
		expect(approved).toEqual(["-100 1"]);
		expect(said.at(-1)).toBe(`2 ${NOW.held}`);
		expect(told).toEqual([
			{
				id: "join:2",
				text: notice({ user: "2", name: "B", handle: "alice" }, WHY.taken),
				at: 0,
				quiet: false,
			},
		]);
	});

	it("lets a member back in", async () => {
		const { join, said, approved } = setup([ALICE]);
		await join.request({ user: "1", chat: "-100", name: "A" });
		await join.reply("1", "@alice");
		await join.check("1", "alice");
		await join.request({ user: "1", chat: "-100", name: "A" });
		expect(approved).toEqual(["-100 1", "-100 1"]);
		expect(said).toHaveLength(3);
	});

	it("list", async () => {
		const { join } = setup([ALICE]);
		expect(join.list("")).toBe("还没有人申请加入。");
		await join.request({ user: "1", chat: "-100", name: "A" });
		await join.reply("1", "@alice");
		await join.check("1", "alice");
		await join.request({ user: "2", chat: "-100", name: "B" });
		expect(join.list("")).toBe("问话中｜B（2）\n已通过｜A（1） x.com/alice");
		expect(join.list(" alice ")).toBe("已通过｜A（1） x.com/alice");
		expect(join.list("2")).toBe("问话中｜B（2）");
		expect(join.list("Bob")).toBe("没有和「Bob」对得上的人。");
	});

	it("reset lets a held applicant start over, but keeps members", async () => {
		const { join, said, lines } = setup([ALICE]);
		await join.request({ user: "1", chat: "-100", name: "A" });
		for (const text of ["你好", "嗯", "就是我"]) await join.reply("1", text);
		expect(join.reset("1")).toBe(
			"已清掉 A（1） 的审核记录。ta的申请如果还挂着，先在 Telegram 里拒绝，ta再点链接就会重新审核。",
		);
		expect(join.list("")).toBe("还没有人申请加入。");
		await join.request({ user: "1", chat: "-100", name: "A" });
		expect(said.at(-1)).toBe(`1 ${NOW.open}`);
		await join.reply("1", "@alice");
		await join.check("1", "alice");
		expect(join.reset("1")).toBe("A（1） x.com/alice 已经是成员了，要移出频道用 /remove 1。");
		expect(join.reset("9")).toBe("没找到 TG id「9」的申请记录，id 可以在 /members 里看到。");
		expect(lines()).toBe(0);
	});

	it("someone they do not follow gets in unless the account is odd", async () => {
		const { join, approved, said, told } = setup([CAROL, BOB]);
		await join.request({ user: "1", chat: "-100", name: "C" });
		await join.reply("1", "@carol");
		await join.check("1", "carol");
		expect(said.at(-1)).toBe(`1 ${NOW.held}`);
		expect(told.map((t) => t.text)).toEqual([
			notice({ user: "1", name: "C", handle: "carol" }, WHY.odd),
		]);
		await join.request({ user: "2", chat: "-100", name: "B" });
		await join.reply("2", "@bob");
		await join.check("2", "bob");
		expect(approved).toEqual(["-100 2"]);
	});

	it("remove", async () => {
		const { join, kicked, said } = setup([ALICE]);
		await join.request({ user: "1", chat: "-100", name: "A" });
		expect(await join.remove("1")).toBe(
			"TG id「1」不是频道成员，/members 里能看到成员和他们的 id。",
		);
		await join.reply("1", "@alice");
		await join.check("1", "alice");
		expect(await join.remove("1")).toBe(
			"已把 A（1） x.com/alice 移出频道并清掉记录，ta再申请会重新审核。",
		);
		expect(kicked).toEqual(["-100 1"]);
		expect(join.list("")).toBe("还没有人申请加入。");
		await join.request({ user: "1", chat: "-100", name: "A" });
		expect(said.at(-1)).toBe(`1 ${NOW.open}`);
	});

	it("drops x_id from an old table", () => {
		const sql = nodeSql();
		sql.exec(
			"CREATE TABLE joins (user TEXT PRIMARY KEY, chat TEXT NOT NULL, name TEXT NOT NULL, status TEXT NOT NULL CHECK (status IN ('asking', 'checking', 'member', 'held')), tries INTEGER NOT NULL, handle TEXT, x_id TEXT UNIQUE, at INTEGER NOT NULL)",
		);
		sql.exec("INSERT INTO joins VALUES ('1', '-100', 'A', 'member', 1, 'Alice', '10', 0)");
		const join = createJoin({
			sql,
			self: { name: "柒夜", voice: "" },
			talk: async () => ({ text: "", handle: null }),
			send: async () => {},
			approve: async () => {},
			kick: async () => {},
			account: async () => null,
			decide: null,
			vet: async () => {},
			tell: async () => {},
			clock: () => 0,
		});
		expect(join.list("")).toBe("已通过｜A（1） x.com/Alice");
		expect(
			sql.exec("SELECT 1 FROM pragma_table_info('joins') WHERE name = 'x_id'").toArray(),
		).toEqual([]);
	});

	it("ignores strangers", async () => {
		const { join, said, vetted } = setup([ALICE]);
		await join.reply("9", "@alice");
		await join.check("9", "alice");
		expect(said).toEqual([]);
		expect(vetted).toEqual([]);
	});
});
