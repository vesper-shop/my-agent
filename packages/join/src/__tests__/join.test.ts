import { describe, expect, it } from "vite-plus/test";
import { DAY } from "@my-agent/core";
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
	const declined: string[] = [];
	const now = { at: 0 };
	const refusing = { times: 0 };
	const blocked = new Set<string>();
	const gone = new Set<string>();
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
			if (gone.has(user)) return false;
			approved.push(`${chat} ${user}`);
			return true;
		},
		decline: async (chat, user) => {
			declined.push(`${chat} ${user}`);
		},
		remove: async (chat, user) => {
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
		clock: () => now.at,
	});
	const lines = () => sql.exec("SELECT 1 FROM join_lines").toArray().length;
	return {
		join,
		sql,
		said,
		approved,
		vetted,
		listed,
		heard,
		told,
		refusing,
		blocked,
		gone,
		lines,
		kicked,
		declined,
		now,
	};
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
		await join.check("1", "alice", true);
		expect(approved).toEqual(["-100 1"]);
		expect(said).toEqual([`1 ${NOW.open}`, `1 ${NOW.reply(1)}`, `1 ${NOW.welcome}`]);
		await join.reply("1", "@alice");
		expect(vetted).toHaveLength(1);
	});

	it("looks again", async () => {
		const { join, said } = setup([]);
		await join.request({ user: "1", chat: "-100", name: "A" });
		await join.reply("1", "@nobody");
		await expect(join.check("1", "nobody", false)).rejects.toThrow("not found yet");
		expect(said).not.toContain(`1 ${NOW.missing("nobody")}`);
		await join.check("1", "nobody", true);
		expect(said.at(-1)).toBe(`1 ${NOW.missing("nobody")}`);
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
		await expect(join.check("1", "alice", true)).rejects.toThrow("Telegram is down");
		expect(listed).toEqual(["已通过｜A（1） x.com/alice"]);
		await join.failed("1");
		await join.check("1", "alice", true);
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
			},
		]);
		expect(join.list("")).toBe("待人工｜A（1） x.com/alice");
	});

	it("holds after three replies", async () => {
		const { join, said, approved, told } = setup([]);
		await join.request({ user: "1", chat: "-100", name: "A" });
		await join.reply("1", "你好");
		await join.reply("1", "@nobody");
		await join.check("1", "nobody", true);
		await join.reply("1", "@ghost");
		await join.check("1", "ghost", true);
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
		await join.check("1", "yiming9876", true);
		for (const text of ["没有啊", "没有啊"]) await join.reply("1", text);
		expect(told).toEqual([
			{
				id: "join:1",
				text: notice({ user: "1", name: "A", handle: "yiming9876" }, WHY.unmatched),
				at: 0,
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
			},
		]);
		expect(join.list("")).toBe("待人工｜A（1）");
	});

	it("one X account per member", async () => {
		const { join, said, approved, told } = setup([ALICE]);
		await join.request({ user: "1", chat: "-100", name: "A" });
		await join.reply("1", "@alice");
		await join.check("1", "alice", true);
		await join.request({ user: "2", chat: "-100", name: "B" });
		await join.reply("2", "@alice");
		await join.check("2", "alice", true);
		expect(approved).toEqual(["-100 1"]);
		expect(said.at(-1)).toBe(`2 ${NOW.held}`);
		expect(told).toEqual([
			{
				id: "join:2",
				text: notice({ user: "2", name: "B", handle: "alice" }, WHY.taken),
				at: 0,
			},
		]);
	});

	it("lets a member back in", async () => {
		const { join, said, approved } = setup([ALICE]);
		await join.request({ user: "1", chat: "-100", name: "A" });
		await join.reply("1", "@alice");
		await join.check("1", "alice", true);
		await join.request({ user: "1", chat: "-100", name: "A" });
		expect(approved).toEqual(["-100 1", "-100 1"]);
		expect(said).toHaveLength(3);
	});

	it("expire", async () => {
		const { join, sql, declined, now } = setup([]);
		for (const user of ["1", "2", "3"]) await join.request({ user, chat: "-200", name: user });
		now.at = DAY - 1;
		await join.reply("2", "在的");
		await join.reply("3", "@alice");
		now.at = DAY;
		await join.expire();
		expect(declined).toEqual(["-200 1"]);
		expect(join.list("")).toBe("问话中｜2（2）\n核对中｜3（3） x.com/alice");
		expect(sql.exec("SELECT DISTINCT user FROM join_lines ORDER BY user").toArray()).toEqual([
			{ user: "2" },
			{ user: "3" },
		]);
		await join.request({ user: "1", chat: "-200", name: "1" });
		expect(join.list("1")).toBe("问话中｜1（1）");
	});

	it("an approval finds the request withdrawn", async () => {
		const { join, gone, said, lines } = setup([ALICE]);
		await join.request({ user: "1", chat: "-100", name: "A" });
		await join.request({ user: "2", chat: "-100", name: "B" });
		gone.add("1").add("2");
		await join.reply("1", "@alice");
		await join.check("1", "alice", true);
		expect(await join.approve("2")).toBe(
			"B（2） 的申请已经不在了，撤回了或在 Telegram 里处理过，记录已清掉。",
		);
		expect(join.list("")).toBe("还没有人申请加入。");
		expect(said.filter((s) => s.endsWith(NOW.welcome))).toEqual([]);
		expect(lines()).toBe(0);
	});

	it("follows who is in the channel", async () => {
		const { join, sql, lines } = setup([ALICE]);
		await join.request({ user: "1", chat: "-100", name: "A" });
		await join.reply("1", "@alice");
		await join.check("1", "alice", true);
		await join.request({ user: "2", chat: "-100", name: "B" });
		await join.reply("2", "@Alice");
		await join.request({ user: "3", chat: "-100", name: "C" });
		join.changed("2", true);
		join.changed("3", true);
		join.changed("9", true);
		expect(join.list("")).toBe("已通过｜A（1） x.com/alice\n已通过｜B（2）\n已通过｜C（3）");
		expect(lines()).toBe(0);
		join.changed("1", false);
		join.changed("2", true);
		expect(join.list("")).toBe("已通过｜B（2）\n已通过｜C（3）");
		expect(sql.exec("SELECT user FROM joins WHERE user = '9'").toArray()).toEqual([]);
	});

	it("list", async () => {
		const { join } = setup([ALICE]);
		expect(join.list("")).toBe("还没有人申请加入。");
		await join.request({ user: "1", chat: "-100", name: "A" });
		await join.reply("1", "@alice");
		await join.check("1", "alice", true);
		await join.request({ user: "2", chat: "-100", name: "B" });
		expect(join.list("")).toBe("问话中｜B（2）\n已通过｜A（1） x.com/alice");
		expect(join.list(" alice ")).toBe("已通过｜A（1） x.com/alice");
		expect(join.list("2")).toBe("问话中｜B（2）");
		expect(join.list("Bob")).toBe("没有和「Bob」对得上的人。");
	});

	it("approve and decline", async () => {
		const { join, said, approved, declined } = setup([ALICE, CAROL]);
		await join.request({ user: "1", chat: "-100", name: "A" });
		for (const text of ["你好", "嗯", "就是我"]) await join.reply("1", text);
		expect(await join.approve("1")).toBe("已通过 A（1）。");
		expect(approved).toEqual(["-100 1"]);
		expect(said.at(-1)).toBe(`1 ${NOW.welcome}`);
		expect(await join.approve("1")).toBe(
			"TG id「1」没有在等审核的申请，/members 里能看到每个人的 id。",
		);
		await join.request({ user: "2", chat: "-100", name: "B" });
		expect(await join.decline("2")).toBe("已拒绝 B（2） 的申请并清掉记录，ta再申请会重新审核。");
		expect(declined).toEqual(["-100 2"]);
		await join.request({ user: "2", chat: "-100", name: "B" });
		expect(said.at(-1)).toBe(`2 ${NOW.open}`);
		await join.request({ user: "3", chat: "-100", name: "C" });
		await join.reply("3", "@carol");
		expect(await join.approve("3")).toBe("C（3） x.com/carol 正在核对 X 账号，等结果出来再处理。");
		await join.request({ user: "4", chat: "-100", name: "D" });
		await join.reply("4", "@alice");
		await join.check("4", "alice", true);
		await join.request({ user: "5", chat: "-100", name: "E" });
		await join.reply("5", "@alice");
		await join.check("5", "alice", true);
		expect(await join.approve("5")).toBe(
			"E（5） x.com/alice 的 X 账号已经登记给别的成员了，先移出那位或拒绝ta。",
		);
	});

	it("someone they do not follow gets in unless the account is odd", async () => {
		const { join, approved, said, told } = setup([CAROL, BOB]);
		await join.request({ user: "1", chat: "-100", name: "C" });
		await join.reply("1", "@carol");
		await join.check("1", "carol", true);
		expect(said.at(-1)).toBe(`1 ${NOW.held}`);
		expect(told.map((t) => t.text)).toEqual([
			notice({ user: "1", name: "C", handle: "carol" }, WHY.odd),
		]);
		await join.request({ user: "2", chat: "-100", name: "B" });
		await join.reply("2", "@bob");
		await join.check("2", "bob", true);
		expect(approved).toEqual(["-100 2"]);
	});

	it("remove", async () => {
		const { join, kicked, said } = setup([ALICE]);
		await join.request({ user: "1", chat: "-100", name: "A" });
		expect(await join.remove("1")).toBe(
			"TG id「1」不是频道成员，/members 里能看到成员和他们的 id。",
		);
		await join.reply("1", "@alice");
		await join.check("1", "alice", true);
		expect(await join.remove("1")).toBe(
			"已把 A（1） x.com/alice 移出频道并清掉记录，ta再申请会重新审核。",
		);
		expect(kicked).toEqual(["-100 1"]);
		expect(join.list("")).toBe("还没有人申请加入。");
		await join.request({ user: "1", chat: "-100", name: "A" });
		expect(said.at(-1)).toBe(`1 ${NOW.open}`);
	});

	it("ignores strangers", async () => {
		const { join, said, vetted } = setup([ALICE]);
		await join.reply("9", "@alice");
		await join.check("9", "alice", true);
		expect(said).toEqual([]);
		expect(vetted).toEqual([]);
	});
});
