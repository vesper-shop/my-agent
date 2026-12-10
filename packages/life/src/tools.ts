import { MINUTE, minutesOf, tool, zone, type Tool } from "@my-agent/core";
import * as v from "valibot";
import { PHONES, type Store } from "./store";

const KEEP_DAYS = 14;
const CHANCE = 0.3;
const AT_ONCE = 3;

const Clock = v.pipe(v.string(), v.regex(/^([01]\d|2[0-3]):[0-5]\d$/, "expected HH:MM"));
const Block = v.object({
	start: Clock,
	end: Clock,
	what: v.pipe(
		v.string(),
		v.nonEmpty(),
		v.maxLength(80),
		v.description("What you do, in your own words"),
	),
	place: v.pipe(
		v.string(),
		v.nonEmpty(),
		v.maxLength(30),
		v.description(
			"Where, by its real name: the actual shop, street, park or mall in your city, or home / the office",
		),
	),
	phone: v.pipe(
		v.picklist(PHONES),
		v.description(
			"How reachable you are: free; glance, checking now and then (shopping, studying); away, phone put away (class, exam, sport, a film)",
		),
	),
});
function ordered(blocks: v.InferOutput<typeof Block>[]) {
	let end = 0;
	for (const b of blocks) {
		if (minutesOf(b.start) < end || minutesOf(b.end) <= minutesOf(b.start)) return false;
		end = minutesOf(b.end);
	}
	return true;
}

export function lifeTools(
	store: Store,
	clock: () => number,
	timezone: string,
	random: () => number,
): Tool[] {
	const local = zone(timezone);
	return [
		tool(
			"plan_day",
			"Plan your own day: what you will do, where and when. Replaces today's plan, so you can also use it when plans change.",
			v.object({
				blocks: v.pipe(v.array(Block), v.minLength(3), v.maxLength(7)),
			}),
			async ({ blocks: planned }) => {
				if (!ordered(planned))
					throw new Error("Blocks must be in order, each ending after it starts");
				const now = clock();
				const day = local.day(now);
				const midnight = now - local.minutes(now) * MINUTE;
				store.plan(
					day,
					KEEP_DAYS,
					planned.map((b) => {
						const length = minutesOf(b.end) - minutesOf(b.start);
						const at = midnight + (minutesOf(b.start) + Math.floor(random() * length)) * MINUTE;
						return { ...b, surprise: random() < CHANCE && at > now ? at : null };
					}),
				);
				return `planned ${planned.length} things for ${day}`;
			},
		),
		tool(
			"take_up",
			"Start something of your own that runs over days or weeks: a game, a project at work, a series, a craft, a short trip. Your days then carry it forward.",
			v.object({ what: v.pipe(v.string(), v.nonEmpty(), v.maxLength(80)) }),
			async ({ what }) => {
				const day = local.day(clock());
				const open = store.ongoing(day).filter((t) => t.until === null);
				if (open.length >= AT_ONCE)
					throw new Error(`You already have ${AT_ONCE} things going; put one down first`);
				store.begin(what, day);
				return "taken up";
			},
		),
		tool(
			"put_down",
			"End something you had going, because it is done or you lost interest.",
			v.object({ id: v.pipe(v.number(), v.integer(), v.description("Its #number")) }),
			async ({ id }) => {
				if (!store.end(id, local.day(clock()))) throw new Error(`Nothing going with #${id}`);
				return "put down";
			},
		),
		tool(
			"note_day",
			"Note something that happened in your own day, in one sentence, so you remember it later and in your diary.",
			v.object({ text: v.pipe(v.string(), v.nonEmpty(), v.maxLength(200)) }),
			async ({ text }) => {
				const now = clock();
				store.note(local.day(now), local.clock(now), text);
				return "noted";
			},
		),
	];
}
