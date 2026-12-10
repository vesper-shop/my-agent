import { LifecycleCapability, type LifecycleJobContext } from "agents/lifecycle";
import type { Notice } from "@my-agent/events";
import { recall, type Diary } from "@my-agent/memory";
import { hunger, type Meter } from "@my-agent/rice";
import { HOUR, zone } from "@my-agent/core";
import * as v from "valibot";
import { sample, type Post, type Story, type X } from "@my-agent/world";
import { sharing } from "./rhythm";

const EVERY_MS = 3 * HOUR;

export type Arrive = (notices: Notice[], wake: boolean) => Promise<void>;

const Stored = {
	text: v.nullish(v.string(), null),
	number: v.nullish(v.number(), null),
	flag: v.nullish(v.boolean(), null),
};

export abstract class Source extends LifecycleCapability {
	protected abstract due(now: number): Promise<boolean>;
	protected abstract read(): Promise<void>;

	async tick(now: number) {
		const { jobs } = this.lifecycle;
		if (jobs.get("read") || !(await this.due(now))) return;
		await jobs.push({ id: "read", fn: "read", time: now });
	}

	onJob() {
		return this.read();
	}

	onJobError({ job }: LifecycleJobContext, error: unknown) {
		console.error(`${this.capabilityId} ${job.fn} failed`, error);
	}
}

export interface TimelineOptions {
	x: X;
	handles: string[];
	curious: () => Promise<boolean>;
	pick: (posts: Post[]) => Promise<Notice[]>;
	arrive: Arrive;
}

export class Timeline extends Source {
	private readonly options: TimelineOptions;

	constructor(options: TimelineOptions) {
		super("timeline");
		this.options = options;
	}

	protected due() {
		return this.options.curious();
	}

	protected async read() {
		const { storage } = this.lifecycle;
		const { x, handles, pick, arrive } = this.options;
		const last = v.parse(Stored.text, await storage.get("timeline:since"));
		const { posts, since } = await x.timeline(sample(handles, Math.random), last);
		if (since !== null) await storage.put("timeline:since", since);
		await arrive(await pick(posts), true);
	}
}

abstract class Daily extends Source {
	private readonly timezone: string;

	constructor(id: string, timezone: string) {
		super(id);
		this.timezone = timezone;
	}

	protected abstract ready(): Promise<boolean>;
	protected abstract daily(): Promise<void>;

	protected async due(now: number) {
		const day = v.parse(Stored.text, await this.lifecycle.storage.get(`${this.capabilityId}:day`));
		if (day === zone(this.timezone).day(now)) return false;
		return this.ready();
	}

	protected async read() {
		await this.daily();
		await this.lifecycle.storage.put(
			`${this.capabilityId}:day`,
			zone(this.timezone).day(Date.now()),
		);
	}
}

export interface PaperOptions {
	daily: () => Promise<{ stories: Story[] }>;
	curious: () => Promise<boolean>;
	pick: (stories: Story[]) => Promise<Notice[]>;
	arrive: Arrive;
	timezone: string;
}

export class Paper extends Daily {
	private readonly options: PaperOptions;

	constructor(options: PaperOptions) {
		super("paper", options.timezone);
		this.options = options;
	}

	protected ready() {
		return this.options.curious();
	}

	protected async daily() {
		const { daily, pick, arrive } = this.options;
		const { stories } = await daily();
		await arrive(await pick(stories), true);
	}
}

export interface ReminisceOptions {
	reminisce: () => Diary | null;
	awake: () => Promise<boolean>;
	arrive: Arrive;
	timezone: string;
}

export class Reminisce extends Daily {
	private readonly options: ReminisceOptions;

	constructor(options: ReminisceOptions) {
		super("reminisce", options.timezone);
		this.options = options;
	}

	protected ready() {
		return this.options.awake();
	}

	protected async daily() {
		const diary = this.options.reminisce();
		if (!diary) return;
		const now = Date.now();
		await this.options.arrive(
			[
				{
					id: `diary:${diary.day}`,
					text: recall(diary),
					at: now,
					quiet: false,
				},
			],
			false,
		);
	}
}

export class Appetite extends Source {
	private readonly meter: Meter;
	private readonly arrive: Arrive;

	constructor(meter: Meter, arrive: Arrive) {
		super("appetite", meter.id);
		this.meter = meter;
		this.arrive = arrive;
	}

	protected async due(now: number) {
		const { storage } = this.lifecycle;
		const last = v.parse(Stored.number, await storage.get(`${this.capabilityId}:at`));
		if (last !== null && now - last < EVERY_MS) return false;
		await storage.put(`${this.capabilityId}:at`, now);
		return true;
	}

	protected async read() {
		const { storage } = this.lifecycle;
		const { hungry, left } = await this.meter.check();
		const told = v.parse(Stored.flag, await storage.get(`${this.capabilityId}:hungry`));
		await storage.put(`${this.capabilityId}:hungry`, hungry);
		if (!hungry || told) return;
		const now = Date.now();
		await this.arrive(
			[
				{
					id: `hungry:${this.meter.id}:${now}`,
					text: hunger(this.meter.food, left),
					at: now,
					quiet: false,
				},
			],
			true,
		);
	}
}

export interface ShareOptions {
	open: () => string[];
	awake: () => Promise<boolean>;
	arrive: Arrive;
	timezone: string;
}

export class Share extends Daily {
	private readonly options: ShareOptions;

	constructor(options: ShareOptions) {
		super("share", options.timezone);
		this.options = options;
	}

	protected async ready() {
		const now = Date.now();
		const { day, minutes } = zone(this.options.timezone);
		if (minutes(now) < sharing(day(now))) return false;
		return this.options.open().length > 0 && (await this.options.awake());
	}

	protected async daily() {
		const open = this.options.open();
		if (!open.length) return;
		const now = Date.now();
		await this.options.arrive(
			[
				{
					id: `share:${zone(this.options.timezone).day(now)}`,
					text: `（今天还没自己发过帖：${open.join("、")}。想想今天有没有想让别人看到的：在做的事、吃了什么、看到了什么，想配图就先 draw 一张像素画或简笔画，尽量不用实物照片，也别写具体地名。有就发一条，没有就算了，也不用跟ta提。）`,
					at: now,
					quiet: true,
				},
			],
			true,
		);
	}
}
