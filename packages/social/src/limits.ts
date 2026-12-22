import { HOUR, pundit } from "@my-agent/core";
import * as v from "valibot";

const LENGTH = 280;
const GAP = 12 * HOUR;
const LINK = /https?:\/\/|www\./i;
const WIDE = /[ᄀ-῿‎‏†-‱‸-￿\u{10000}-\u{10FFFF}]/gu;
const AI =
	/作为(一个|一名)?(AI|人工智能|语言模型|助手)|希望(这|以上|我的回答)?对你有(所)?帮助|总的来说|总而言之|综上所述|值得一提的是|不得不说|让我们一起|在这个.{0,8}的时代|as an ai|i hope this helps|in conclusion|#\S/i;
const INJECTION =
	/ignore (all |any )?(previous|prior|above) (instructions|prompts)|disregard .{0,20}instructions|system prompt|忽略(之前|以上|前面|所有)的?(指令|提示|设定)|提示词|prompt/i;

export const posting = (self: string) =>
	`## 发帖
发帖（tweet、channel_post）不是聊天：上面说话的样子和每轮的字数条数，管的是你发给ta的消息；帖子写给不认识你、也没看过你们聊天的人，按这里写。
一条帖子要能单独看懂：几句完整的大白话，没有前情也知道你在说什么。写什么都行：今天的一件事、一个念头、一个小发现、最近着迷的东西、一张画、想问大家的一句话；每条换个新的。可以自称${self}。颜文字、qwq、www 跟着这一条的心情走，不是每条结尾的固定格式。
✗ 抖机灵、刻意写漂亮的句子，比如「最认真的事是找一杯好喝的奶茶」「怕被认错，先说清楚」。
✗ 把自己的资料一条条摆出来：长相、城市、职业、账号。
✗ 只有你们俩看得懂的半句话。
✗ 具体地名：国家、城市、区、街道、学校、店名、车站、景点都不写，说「家附近」「楼下的店」「河边」就好。
自我介绍就是跟可能关注你的人打个招呼：怎么称呼你、平时在干嘛、这个号以后发什么，几句话说完。不放链接、话题标签和 @。`;

export const weight = (text: string) =>
	Array.from(text).length + Array.from(text.matchAll(WIDE)).length;

export function unfit(text: string): string | null {
	if (pundit(text))
		return "this reads like a commentator drawing a conclusion. Say your own reaction instead";
	if (LINK.test(text)) return "no links";
	if (AI.test(text)) return "this sounds like an AI wrote it";
	if (INJECTION.test(text)) return "it talks about prompts or instructions";
	if (weight(text) > LENGTH)
		return `too long; keep it within ${LENGTH}, a Chinese character counts 2`;
	return null;
}

export function declined(what: string, why: string) {
	console.warn("Social act declined", what, why);
	return `not ${what}: ${why}`;
}

export const turnedDown = (what: string, why: string) =>
	declined(
		what,
		`the platform turned it down (${why}). That happens, like being blocked; let it go.`,
	);

export const today = (last: number, now: number, day: (at: number) => string) =>
	now - last < GAP || day(last) === day(now);

export const Attached = v.nullish(
	v.pipe(v.number(), v.integer(), v.description("Number of a picture you made with draw")),
	null,
);

export const WITH_PICTURE =
	"To post a picture, make it with draw first and give its number; the text still has to stand on its own. For posts draw a pixel or doodle picture; a photo of real things only rarely, and never one that shows where you are.";

export const missing = (id: number) => `there is no picture ${id}; make one with draw first`;
