import { describe, expect, it } from "vite-plus/test";
import { nodeSql } from "@my-agent/core/testing";
import type { Notice } from "@my-agent/events";
import { createJoin, handleOf, notice, NOW, WHY, type Linked } from "../index";

function setup(known: Linked[]) {
	const said: string[] = [];
	const approved: string[] = [];
	const vetted: string[] = [];
	const listed: string[] = [];
	const heard: string[] = [];
	const told: Notice[] = [];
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
		linked: async (handle) => {
			const found = known.find((k) => k.handle.toLowerCase() === handle.toLowerCase());
			return found ? found : null;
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
	return { join, said, approved, vetted, listed, heard, told, refusing, blocked, lines };
}

const ALICE = { id: "10", handle: "Alice" };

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
		expect(listed).toEqual(["已通过｜A（1） x.com/Alice"]);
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
		expect(join.list("")).toBe("问话中｜B（2）\n已通过｜A（1） x.com/Alice");
		expect(join.list(" alice ")).toBe("已通过｜A（1） x.com/Alice");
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
		expect(join.reset("1")).toBe("A（1） x.com/Alice 已经是成员了，不用重置。");
		expect(join.reset("9")).toBe("没找到 TG id「9」的申请记录，id 可以在 /members 里看到。");
		expect(lines()).toBe(0);
	});

	it("ignores strangers", async () => {
		const { join, said, vetted } = setup([ALICE]);
		await join.reply("9", "@alice");
		await join.check("9", "alice");
		expect(said).toEqual([]);
		expect(vetted).toEqual([]);
	});
});
