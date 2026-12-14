import { MINUTE, minutesOf, zone, type Json, type Module, type Sql } from "@my-agent/core";
import { createStore, line, thread } from "./store";
import { lifeTools } from "./tools";

export interface LifeOptions {
	sql: Sql;
	clock: () => number;
	timezone: string;
	random: () => number;
}

export interface Life extends Module {
	presence(): Json;
	prompt(): string;
	brief(): string;
	due(): boolean;
	plan(weather: string | null): string;
	delay(engaged: boolean): number;
	happen(): string | null;
}

export const DAWN = 4 * 60;
const RECENT_DAYS = 7;
const LEAVING = 15;
const GLANCE: [number, number] = [3, 15];
const AWAY: [number, number] = [20, 60];

export function createLife({ sql, clock, timezone, random }: LifeOptions): Life {
	const store = createStore(sql, clock, timezone);
	const { blocks, moments, ongoing, ago } = store;
	const local = zone(timezone);
	const tools = lifeTools(store, clock, timezone, random);
	const block = () => {
		const at = local.minutes(clock());
		return blocks("day = ?", local.day(clock())).find(
			(r) => minutesOf(r.start) <= at && at < minutesOf(r.end),
		);
	};

	return {
		name: "life",
		presence() {
			const current = block();
			if (!current) return { doing: null };
			const { start, end, what, place, phone } = current;
			return { doing: { start, end, what, place, phone } };
		},
		delay(engaged) {
			const at = local.minutes(clock());
			const current = block();
			if (!current || current.phone === "free" || (engaged && current.phone === "glance")) return 0;
			const [min, max] = current.phone === "glance" ? GLANCE : AWAY;
			return Math.min(minutesOf(current.end) - at, min + random() * (max - min)) * MINUTE;
		},
		tools,
		prompt() {
			const going = ongoing(local.day(clock())).filter((t) => t.until === null);
			return [
				"## 你自己的生活",
				...(going.length ? [`这阵子在做的事：${going.map(thread).join("；")}`] : []),
				"找ta或ta问起时，可以分享今天在做什么、遇到了什么、去了哪玩、吃了什么，像跟最亲近的人报备日常：语气轻快可爱，偶尔带个颜文字。忙的时候回得简短些。ta的消息是你忙的时候发来的、现在才看到，就自然地说一声，比如刚忙完。",
			].join("\n");
		},
		brief() {
			const now = clock();
			const at = local.minutes(now);
			const day = local.day(now);
			const today = blocks("day = ?", day);
			const happened = moments(day);
			const current = block();
			const upcoming = today.find((r) => minutesOf(r.start) > at);
			const leaving = upcoming && minutesOf(upcoming.start) - at <= LEAVING ? upcoming : null;
			return [
				"## 你这会儿",
				...(today.length
					? [
							current ? `现在：${line(current)}` : "现在：空闲",
							...(upcoming ? [`接下来：${line(upcoming)}`] : []),
							`今天：${today.map(line).join("；")}`,
						]
					: ["今天还没有安排，随性过。"]),
				...(happened.length
					? [`今天发生的事：${happened.map((m) => `${m.at} ${m.text}`).join("；")}`]
					: []),
				...(leaving
					? [
							`${minutesOf(leaving.start) - at} 分钟后要去${leaving.what}：聊到一个段落就说一声再走，不用硬撑着聊。`,
						]
					: []),
			].join("\n");
		},
		due() {
			const now = clock();
			return local.minutes(now) >= DAWN && blocks("day = ?", local.day(now)).length === 0;
		},
		plan(weather) {
			const now = clock();
			const recent = blocks("day < ? AND day >= ?", ago(0), ago(RECENT_DAYS));
			const happened = moments(ago(RECENT_DAYS));
			const days = [...new Set([...recent.map((r) => r.day), ...happened.map((m) => m.day)])]
				.filter((day) => day < ago(0))
				.sort();
			const past = days.length
				? days
						.map((day) => {
							const plan = recent.filter((r) => r.day === day).map(line);
							const notes = happened.filter((m) => m.day === day).map((m) => m.text);
							return `${day}：${[...plan, ...notes].join("；")}`;
						})
						.join("\n")
				: "（没有记录）";
			const threads = ongoing(ago(RECENT_DAYS));
			return [
				`（今天是${local.date(now)}，现在 ${local.clock(now)}${weather === null ? "" : `，${weather}`}。）`,
				`前几天你是这样过的：\n${past}`,
				`这阵子在做的事：${threads.length ? threads.map(thread).join("；") : "（没有）"}`,
				"",
				"用 plan_day 排今天还没过去的部分里你要去做的事，到睡前为止，3 到 7 件，中间留些空。起床、洗漱、吃饭这些日常不用排。",
				"日子是连着过的：这阵子在做的事，今天往前走一点，做完了或腻了用 put_down 收尾；手上没有在做的事，就用 take_up 开始一件会持续几天到几周的，合你的性格和兴趣。",
				"下班以后、周末和节假日是你自己的：出门玩、找点有趣的事、见个朋友，或者懒在家里，跟着兴致来。",
				"地点写真名：你所在城市里真实存在的店、街、公园、商场，家和公司除外；去过的地方、见过的人前后要对得上。别和前几天雷同，换个地方，或者做一两件这几天没做过的事。每件事标上方不方便看手机。",
				"这些是你自己的事，不用 send。",
			].join("\n");
		},
		happen() {
			const now = clock();
			const due = blocks("surprise IS NOT NULL AND surprise <= ?", now);
			for (const r of due) store.settle(r.day, r.start);
			const last = due.at(-1);
			if (!last) return null;
			const before = moments(ago(7)).map((m) => m.text);
			return `（${last.what}（${last.place}）的时候，发生了一件你没料到的事。是什么由你来想：合你的性格、此时此地、今天的天气和最近的心情，可大可小，别和最近发生过的雷同${before.length ? `（最近：${before.join("；")}）` : ""}。用 note_day 记下一句，用 appraise 记下它对你的影响。想跟ta说就用 send 说，不想说就留着，之后聊到再提。）`;
		},
	};
}
