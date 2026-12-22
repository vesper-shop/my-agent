import { choice, noul, type Decide, type Questions } from "@my-agent/decide";
import * as v from "valibot";
import catalog from "./catalog.json";

const Catalog = v.object({
	categories: v.record(v.pipe(v.string(), v.regex(/^[a-z]+$/)), v.string()),
	packs: v.array(
		v.object({
			key: v.string(),
			items: v.array(
				v.object({ name: v.string(), value: v.pipe(v.string(), v.url()), category: v.string() }),
			),
		}),
	),
});

interface Sticker {
	pack: string;
	url: string;
}

export interface StickerState {
	since: number;
	last: Sticker | null;
}

export const StickerState = v.object({
	since: v.number(),
	last: v.nullable(v.object({ pack: v.string(), url: v.string() })),
});

export interface StickersOptions {
	random: () => number;
	decide: Decide | null;
	store: { load(): StickerState | null; save(state: StickerState): void };
	seen: { get(key: string): string | null; put(key: string, text: string): void };
}

export interface Stickers {
	pick(text: string, recent: string[]): Promise<{ url: string; text: string } | null>;
	recognize(key: string, look: () => Promise<string>): Promise<string>;
}

const COOLDOWN = 4;
const SEND_THRESHOLD = 0.4;

export function createStickers({ random, decide, store, seen }: StickersOptions): Stickers {
	const { categories, packs } = v.parse(Catalog, catalog);
	const pools = new Map<string, Sticker[]>();
	for (const pack of packs)
		for (const item of pack.items) {
			if (!(item.category in categories))
				throw new Error(`Unknown sticker category ${item.category} on ${pack.key}_${item.name}`);
			const sticker = { pack: pack.key, url: item.value };
			const pool = pools.get(item.category);
			if (pool) pool.push(sticker);
			else pools.set(item.category, [sticker]);
		}
	const [first, ...rest] = [...pools.keys()];
	if (!first) throw new Error("Sticker catalog is empty");
	const keys: [string, ...string[]] = [first, ...rest];
	const questions: Questions = {
		send: {
			type: "noul",
			instructions:
				"`companion` just sent `reply` in a casual chat. Would they follow it with a sticker, the way friends now and then drop one?",
			criteria: {
				true: "A sticker adds to the moment: a joke, a greeting, a goodnight, a shared feeling",
				false: "Words are enough, or the moment is serious or practical",
			},
		},
		category: {
			type: "choice",
			instructions: "Which kind of sticker fits `reply` best?",
			criteria: Object.fromEntries(Object.entries(categories).filter(([k]) => pools.has(k))),
		},
	};
	const Answers = v.object({ send: noul, category: choice(keys) });
	const saved = store.load();
	let since = saved === null ? COOLDOWN - 1 : saved.since;
	let last = saved === null ? null : saved.last;

	return {
		async recognize(key, look) {
			const known = seen.get(key);
			if (known !== null) return known;
			const text = await look();
			seen.put(key, text);
			return text;
		},
		async pick(text, recent) {
			since += 1;
			store.save({ since, last });
			if (decide === null || since < COOLDOWN) return null;
			const answers = v.parse(
				Answers,
				await decide({ recent: recent.slice(-6), reply: text }, questions),
			);
			const pool = pools.get(answers.category.choice);
			if (!pool || answers.send.noul < SEND_THRESHOLD) return null;
			const fresh = pool.length > 1 ? pool.filter((s) => s !== last) : pool;
			const kept = fresh.filter((s) => last !== null && s.pack === last.pack);
			const choices = kept.length ? kept : fresh;
			const sticker = choices[Math.floor(random() * choices.length)];
			if (!sticker) throw new RangeError("random() must be in [0, 1)");
			last = sticker;
			since = 0;
			store.save({ since, last });
			return {
				url: sticker.url,
				text: `（发了一个表情包：${categories[answers.category.choice]}）`,
			};
		},
	};
}
