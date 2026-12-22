import type { Decide, State } from "@my-agent/decide";
import { describe, expect, it } from "vite-plus/test";
import catalog from "../catalog.json";
import { createStickers, type StickerState, type Stickers } from "../index";

const packOf = new Map(catalog.packs.flatMap((p) => p.items.map((i) => [i.value, p.key])));
const keys = Object.keys(catalog.categories);

const answer = (send: number, category: string) => ({
	send: { type: "noul", noul: send },
	category: {
		type: "choice",
		choice: category,
		probabilities: Object.fromEntries(keys.map((k) => [k, k === category ? 1 : 0])),
		confidence: 1,
	},
});

function memory() {
	let saved: StickerState | null = null;
	return { load: () => saved, save: (state: StickerState) => void (saved = state) };
}

function seen() {
	const known = new Map<string, string>();
	return {
		get: (key: string) => {
			const text = known.get(key);
			return text === undefined ? null : text;
		},
		put: (key: string, text: string) => void known.set(key, text),
	};
}

function setup(send: number, category: string, random = () => 0) {
	const states: State[] = [];
	const decide: Decide = async (state) => (states.push(state), answer(send, category));
	const store = memory();
	return {
		stickers: createStickers({ random, decide, store, seen: seen() }),
		states,
		decide,
		store,
	};
}

async function after(stickers: Stickers, times: number) {
	const picked: (string | null)[] = [];
	for (let i = 0; i < times; i++) {
		const sticker = await stickers.pick(`第${i}条`, ["在吗"]);
		picked.push(sticker === null ? null : sticker.url);
	}
	return picked;
}

describe("stickers", () => {
	it("cooldown", async () => {
		const { stickers, states } = setup(0.9, "happy");
		const picked = await after(stickers, 5);
		expect(picked[0]).toMatch(/^https:\/\//);
		expect(picked.slice(1, 4)).toEqual([null, null, null]);
		expect(picked[4]).toMatch(/^https:\/\//);
		expect(states).toEqual([
			{ recent: ["在吗"], reply: "第0条" },
			{ recent: ["在吗"], reply: "第4条" },
		]);
	});

	it("says what it sent", async () => {
		const { stickers } = setup(0.9, "shy");
		expect(await stickers.pick("嗯", [])).toMatchObject({
			text: `（发了一个表情包：${catalog.categories.shy}）`,
		});
	});

	it("cooldown survives restart", async () => {
		const { stickers, decide, store } = setup(0.9, "happy");
		await after(stickers, 2);
		const again = createStickers({ random: () => 0, decide, store, seen: seen() });
		expect(await after(again, 3)).toEqual([null, null, expect.stringMatching(/^https:\/\//)]);
	});

	it("declined", async () => {
		const { stickers, states } = setup(0.24, "happy");
		expect(await after(stickers, 6)).toEqual(Array(6).fill(null));
		expect(states).toHaveLength(6);
	});

	it("one pack", async () => {
		const { stickers } = setup(0.9, "happy", () => 0.99);
		const urls = (await after(stickers, 12)).filter((p) => p !== null);
		expect(urls[1]).not.toBe(urls[0]);
		expect(new Set(urls.map((url) => packOf.get(url))).size).toBe(1);
	});

	it("never without decide", async () => {
		expect(
			await after(
				createStickers({ random: () => 0, decide: null, store: memory(), seen: seen() }),
				8,
			),
		).toEqual(Array(8).fill(null));
	});

	it("malformed answer", async () => {
		const stickers = createStickers({
			random: () => 0,
			decide: async () => answer(0.9, "nope"),
			store: memory(),
			seen: seen(),
		});
		await expect(stickers.pick("嗯", [])).rejects.toThrow();
	});

	it("bad random", async () => {
		const { stickers } = setup(0.9, "happy", () => 1);
		await expect(stickers.pick("嗯", [])).rejects.toThrow(RangeError);
	});

	it("recognizes a sticker once", async () => {
		const { stickers } = setup(0.9, "happy");
		const looked: string[] = [];
		const look = async () => (looked.push("look"), "一只举牌的猫");
		expect(await stickers.recognize("u1", look)).toBe("一只举牌的猫");
		expect(await stickers.recognize("u1", look)).toBe("一只举牌的猫");
		expect(looked).toHaveLength(1);
	});
});
