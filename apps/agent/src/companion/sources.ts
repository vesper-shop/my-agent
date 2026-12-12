import type { Notice } from "@my-agent/events";
import { recall, type Diary } from "@my-agent/memory";
import { hunger, type Meter } from "@my-agent/rice";
import { HOUR, zone } from "@my-agent/core";
import { sample, type Post, type Story, type X } from "@my-agent/world";
import { sharing } from "./rhythm";

const EVERY_MS = 3 * HOUR;

export type Arrive = (notices: Notice[], wake: boolean) => Promise<void>;

export interface Memo {
	text(key: string): Promise<string | null>;
	number(key: string): Promise<number | null>;
	flag(key: string): Promise<boolean | null>;
	put(key: string, value: string | number | boolean): Promise<void>;
}

export interface Feed {
	kind: string;
	name: string | null;
	due(now: number, memo: Memo): Promise<boolean>;
	read(memo: Memo): Promise<void>;
}

export interface TimelineOptions {
	x: X;
	handles: string[];
	curious: () => Promise<boolean>;
	pick: (posts: Post[]) => Promise<Notice[]>;
	arrive: Arrive;
}

export function timeline({ x, handles, curious, pick, arrive }: TimelineOptions): Feed {
	return {
		kind: "timeline",
		name: null,
		due: () => curious(),
		async read(memo) {
			const { posts, since } = await x.timeline(
				sample(handles, Math.random),
				await memo.text("since"),
			);
			if (since !== null) await memo.put("since", since);
			await arrive(await pick(posts), true);
		},
	};
}

function daily(
	kind: string,
	timezone: string,
	ready: (now: number) => Promise<boolean>,
	run: (now: number) => Promise<void>,
): Feed {
	const { day } = zone(timezone);
	return {
		kind,
		name: null,
		async due(now, memo) {
			if ((await memo.text("day")) === day(now)) return false;
			return ready(now);
		},
		async read(memo) {
			const now = Date.now();
			await run(now);
			await memo.put("day", day(now));
		},
	};
}

export interface PaperOptions {
	daily: () => Promise<{ stories: Story[] }>;
	curious: () => Promise<boolean>;
	pick: (stories: Story[]) => Promise<Notice[]>;
	arrive: Arrive;
	timezone: string;
}

export function paper(options: PaperOptions): Feed {
	return daily(
		"paper",
		options.timezone,
		() => options.curious(),
		async () => {
			const { stories } = await options.daily();
			await options.arrive(await options.pick(stories), true);
		},
	);
}

export interface ReminisceOptions {
	reminisce: () => Diary | null;
	awake: () => Promise<boolean>;
	arrive: Arrive;
	timezone: string;
}

export function reminisce(options: ReminisceOptions): Feed {
	return daily(
		"reminisce",
		options.timezone,
		() => options.awake(),
		async (now) => {
			const diary = options.reminisce();
			if (!diary) return;
			await options.arrive(
				[{ id: `diary:${diary.day}`, text: recall(diary), at: now, quiet: false }],
				false,
			);
		},
	);
}

export interface ShareOptions {
	open: () => string[];
	posted: () => string[];
	awake: () => Promise<boolean>;
	arrive: Arrive;
	timezone: string;
}

export function share(options: ShareOptions): Feed {
	const { day, minutes } = zone(options.timezone);
	return daily(
		"share",
		options.timezone,
		async (now) => {
			if (minutes(now) < sharing(day(now))) return false;
			return options.open().length > 0 && (await options.awake());
		},
		async (now) => {
			const open = options.open();
			if (!open.length) return;
			const posted = options.posted();
			await options.arrive(
				[
					{
						id: `share:${day(now)}`,
						text: [
							`（今天还没自己发过帖：${open.join("、")}。想想今天有没有想让别人看到的：在做的事、吃了什么、看到了什么，想配图就先 draw 一张像素画或简笔画，尽量不用实物照片，也别写具体地名。有就发一条，没有就算了，也不用跟ta提。）`,
							...(posted.length
								? [
										`你最近发过：\n${posted.map((p) => `- ${p}`).join("\n")}\n别再写同一类事：换个题材，也换个写法。`,
									]
								: []),
						].join("\n"),
						at: now,
						quiet: true,
					},
				],
				true,
			);
		},
	);
}

export function appetite(meter: Meter, arrive: Arrive): Feed {
	return {
		kind: "appetite",
		name: meter.id,
		async due(now, memo) {
			const last = await memo.number("at");
			if (last !== null && now - last < EVERY_MS) return false;
			await memo.put("at", now);
			return true;
		},
		async read(memo) {
			const { hungry, left } = await meter.check();
			const told = await memo.flag("hungry");
			await memo.put("hungry", hungry);
			if (!hungry || told) return;
			const now = Date.now();
			await arrive(
				[
					{
						id: `hungry:${meter.id}:${now}`,
						text: hunger(meter.food, left),
						at: now,
						quiet: false,
					},
				],
				true,
			);
		},
	};
}
