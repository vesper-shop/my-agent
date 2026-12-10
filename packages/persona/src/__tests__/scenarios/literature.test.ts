import { appraisal, perceived } from "../fixture";
import { describe, expect, it } from "vite-plus/test";
import { HOUR, MIN, at, heartbeats, peak, routine, run, says, xiaoman } from "./kit";
import type { SimEvent } from "../../simulate";

describe("《祝福》鲁迅：同一个悲伤的故事被反复讲述", () => {
	// 祥林嫂一遍遍讲阿毛被狼叼走；听的人从同情到麻木。预测：习惯化让同类情绪逐次减弱，
	// 期待学会后预测误差变小；但「需要照顾」不习惯化；隔天自发恢复。
	const telling = (time: number): SimEvent[] =>
		says(time, "我真傻，真的，我单知道下雪的时候野兽在山里没有食吃……", {
			notice: perceived({
				emotions: [{ label: "grief", intensity: 0.9 }],
				need: "被倾听",
				cause: "孩子没了",
			}),
			appraise: appraisal({
				cause: "对方又讲起孩子没了",
				fortune: { of: "user", desirability: -0.8 },
			}),
		});
	const events = [0, 40, 80, 120, 160]
		.flatMap((m) => telling(at(0, 14) + m * MIN))
		.concat(telling(at(1, 14)));
	const r = run(xiaoman, at(0, 13), at(1, 15), events);
	const pity = r.felt.flatMap((f) =>
		f.emotions.filter((e) => e.kind === "pity").map((e) => e.intensity),
	);
	const [first, , , , fifth, nextDay] = pity;
	if (first === undefined || fifth === undefined || nextDay === undefined)
		throw new Error(`expected six tellings, felt pity ${pity.length} times`);

	it("habituates", () => {
		const firstFive = pity.slice(0, 5);
		expect(firstFive).toEqual([...firstFive].sort((a, b) => b - a));
		expect(new Set(firstFive).size).toBe(5);
		expect(fifth / first).toBeLessThan(0.5);
	});

	it("expects it", () => {
		const deltas = r.felt.slice(0, 5).flatMap((f) => (f.delta === null ? [] : [Math.abs(f.delta)]));
		expect(deltas).toHaveLength(5);
		expect(Math.min(...deltas.slice(0, 1))).toBeGreaterThan(Math.max(...deltas.slice(4)));
	});

	it("care holds", () => {
		for (const m of [5, 45, 85, 125, 165])
			expect(r.at(at(0, 14) + m * MIN)).toMatchObject({
				stakes: true,
				reasoning: "medium",
				tier: "main",
			});
	});

	it("recovers overnight", () => {
		expect(nextDay / first).toBeGreaterThan(0.9);
	});
});

describe("《故乡》鲁迅：久别重逢，对方却生分了", () => {
	// 童年的闰土二十年后喊出一声「老爷」。预测：分离期间连接驱力饱和、主动开口但不追发、
	// 亲密度在一周后缓慢回落；重逢时期待落空 → 失望 → 退缩。
	const close: SimEvent[] = Array.from({ length: 10 }, (_, d) => [
		...says(at(d, 21), "今天又想起小时候一起捉鸟的事", {
			appraise: appraisal({ cause: "一起回忆童年", appealingness: 0.7, desirability: 0.5 }),
		}),
		{ at: at(d, 23, 50), reflect: { closer: 1, trust: 1, change: "" } },
	]).flat();
	const reunion: SimEvent[] = [
		{
			at: at(40, 19),
			appraise: appraisal({
				cause: "对方说今晚会来找我",
				desirability: 0.8,
				prospect: "unconfirmed",
			}),
		},
		...says(at(40, 21), "您好……这些年承蒙关照", {
			notice: perceived({
				emotions: [
					{ label: "embarrassment", intensity: 0.6 },
					{ label: "neutral", intensity: 0.5 },
				],
				cause: "拘谨客气",
			}),
			appraise: appraisal({
				cause: "对方变得客气又疏远",
				desirability: 0.8,
				prospect: "disconfirmed",
			}),
		}),
	];
	const r = run(xiaoman, at(0, 20), at(40, 22), [...close, ...heartbeats(10, 39), ...reunion]);

	it("grows close", () => {
		expect(r.at(at(9, 23, 55)).intimacy).toBeCloseTo(0.05 + 10 * 0.03, 2);
		expect(r.at(at(9, 23, 55)).stage).toBe("exploratory");
	});

	it("no chasing", () => {
		expect(r.at(at(12, 18)).drive).toBe("connection");
		expect(r.at(at(20, 18)).driveValue).toBeGreaterThan(0.9);
		expect(r.beats.filter((b) => b.act)).toHaveLength(1);
		expect(
			r.beats.filter((b) => b.reason === "last proactive message is unanswered").length,
		).toBeGreaterThan(100);
	});

	it("cools slowly", () => {
		const before = r.at(at(9, 23, 55)).intimacy;
		const after = r.at(at(40, 20)).intimacy;
		expect(after).toBeLessThan(before);
		expect(after).toBeGreaterThan(before - 0.1);
	});

	it("hope to withdrawal", () => {
		expect(r.felt.find((f) => f.cause === "对方说今晚会来找我")?.emotions[0]?.kind).toBe("hope");
		expect(r.felt.at(-1)?.emotions[0]?.kind).toBe("disappointment");
		expect(r.at(at(40, 21, 5)).tendency).toBe("withdraw");
		expect(r.at(at(40, 21, 5)).p).toBeLessThan(r.at(at(40, 20)).p);
	});
});

describe("《背影》朱自清：深夜想起父亲", () => {
	// 回忆父亲在月台的背影，伤感与感激交织。预测：混合情绪并存（心疼 + 喜欢），
	// 倾向弥补 / 靠近而非退缩；因对方难过而多想、多说。
	const r = run(xiaoman, at(0, 21), at(0, 23), [
		...says(at(0, 22), "突然想起那年我爸翻过月台给我买橘子，背影胖胖的，眼泪一下就出来了", {
			notice: perceived({
				emotions: [
					{ label: "sadness", intensity: 0.7 },
					{ label: "love", intensity: 0.7 },
					{ label: "gratitude", intensity: 0.6 },
				],
				need: "被理解",
				cause: "想起父亲",
			}),
			appraise: appraisal({
				cause: "对方想起父亲落泪",
				fortune: { of: "user", desirability: -0.4 },
				appealingness: 0.6,
			}),
		}),
	]);
	const moment = r.at(at(0, 22, 5));

	it("mixed feelings", () => {
		expect(moment.emotions).toEqual(expect.arrayContaining(["pity", "liking"]));
	});

	it("leans in", () => {
		expect(["repair", "approach"]).toContain(moment.tendency);
		expect(moment).toMatchObject({ stakes: true, reasoning: "medium" });
		expect(moment.maxBubbles).toBeGreaterThanOrEqual(2);
	});

	// PAD averaging cannot hold "sad and loving" at once: bittersweet reads near neutral.
	// Care still switches on, because stakes look at the distress labels themselves.
	it("bittersweet", () => {
		expect(Math.abs(moment.userP)).toBeLessThan(0.4);
	});
});

describe("《苦恼》契诃夫：深夜无人可诉", () => {
	// 车夫约纳的儿子死了，没人愿意听，最后讲给马听。预测：深夜异常时间的求助会被识别
	// （个体基线），即便角色按作息已睡，也醒来用主模型、多想、多说几句。
	const r = run(xiaoman, at(0, 19), at(14, 3, 30), [
		...routine([0, 1, 2, 3, 4, 5, 6, 7, 8, 9]),
		...says(at(14, 2, 40), "睡不着。儿子走了一周了，跟谁说都没人听", {
			notice: perceived({
				emotions: [{ label: "grief", intensity: 0.95 }],
				need: "有人听",
				cause: "儿子去世",
			}),
			appraise: appraisal({
				cause: "对方深夜说儿子去世没人听",
				fortune: { of: "user", desirability: -0.9 },
			}),
		}),
	]);
	const night = r.at(at(14, 2, 45));

	it("unusual hour", () => {
		expect(night.signals).toContain("unusual_hour");
	});

	it("wakes up", () => {
		expect(night.alertness).toBe("asleep");
		expect(night).toMatchObject({ stakes: true, tier: "main", reasoning: "medium" });
		expect(night.maxBubbles).toBeGreaterThanOrEqual(2);
	});
});

describe("《麦琪的礼物》欧·亨利：期待、落空，然后被感动", () => {
	// 她卖了头发给他买表链，他卖了表给她买发梳。预测：期待（hope）→ 礼物没用的失望 →
	// 明白对方的牺牲后感激与喜欢；最终心情高于开头，倾向靠近；预测误差先负后正。
	const r = run(xiaoman, at(0, 18), at(0, 23), [
		...says(at(0, 19), "今晚圣诞，我给他准备了礼物，好紧张他喜不喜欢", {
			appraise: appraisal({
				cause: "对方期待圣诞礼物",
				fortune: { of: "user", desirability: 0.6 },
				desirability: 0.5,
				prospect: "unconfirmed",
			}),
		}),
		...says(at(0, 21), "他把表卖了给我买了梳子……可我把头发剪了", {
			notice: perceived({
				emotions: [
					{ label: "surprise", intensity: 0.8 },
					{ label: "disappointment", intensity: 0.5 },
				],
				cause: "礼物都用不上了",
			}),
			appraise: appraisal({ cause: "礼物都用不上了", desirability: 0.5, prospect: "disconfirmed" }),
		}),
		...says(at(0, 21, 20), "但我们都为对方卖掉了最宝贵的东西", {
			notice: perceived({
				emotions: [
					{ label: "love", intensity: 0.9 },
					{ label: "gratitude", intensity: 0.8 },
				],
				cause: "明白彼此的心意",
			}),
			appraise: appraisal({
				cause: "他们为彼此牺牲",
				action: { agent: "user", praiseworthiness: 0.9 },
				desirability: 0.7,
				appealingness: 0.8,
			}),
		}),
	]);

	it("hope to love", () => {
		expect(r.felt.map((f) => f.emotions.map((e) => e.kind))).toEqual([
			["hope", "happyFor"],
			["disappointment"],
			["gratitude", "liking"],
		]);
	});

	it("ends warmer", () => {
		expect(r.at(at(0, 21, 30)).p).toBeGreaterThan(r.at(at(0, 18, 55)).p);
		expect(r.at(at(0, 21, 25)).tendency).toBe("approach");
		expect(r.felt[1]?.delta).toBeLessThan(0);
		expect(r.felt[2]?.delta).toBeGreaterThan(0);
	});
});

describe("《白象似的群山》海明威：一场压着火的对话", () => {
	// 车站酒吧里一对男女句句带刺。预测：反复的冲突把唤醒推高进入反应模式，但对方不好受时
	// 照顾优先于反应（仍多想）；同类愤怒逐次减弱；几小时后压力明显消退。
	const jabs = [
		"你就会这么说",
		"随便你",
		"我说了没事",
		"你根本不在乎",
		"别再说了",
		"好啊都听你的",
		"我只是随口一说",
		"算了",
	]
		.map((text, i) =>
			says(at(0, 16) + i * 5 * MIN, text, {
				notice: perceived({
					emotions: [
						{ label: "annoyance", intensity: 0.7 },
						{ label: "disapproval", intensity: 0.5 },
					],
					cause: "话里带刺",
				}),
				appraise: appraisal({
					cause: "对方话里带刺",
					action: { agent: "user", praiseworthiness: -0.5 },
					desirability: -0.5,
				}),
			}),
		)
		.flat();
	const r = run(xiaoman, at(0, 15), at(0, 23), jabs);

	it("reactive", () => {
		expect(r.samples.some((s) => s.at <= at(0, 17) && s.mode === "reactive")).toBe(true);
		expect(r.at(at(0, 16, 40)).tendency).toBe("confront");
	});

	it("still thinks", () => {
		expect(r.at(at(0, 16, 40))).toMatchObject({ stakes: true, reasoning: "medium" });
	});

	it("less inflamed", () => {
		const anger = r.felt.map((f) =>
			f.emotions.filter((e) => e.kind === "anger").reduce((sum, e) => sum + e.intensity, 0),
		);
		expect(anger).toHaveLength(8);
		expect(Math.max(...anger.slice(7))).toBeLessThan(Math.min(...anger.slice(0, 1)) * 0.5);
	});

	it("stress fades", () => {
		const high = peak(r.samples, "stress", at(0, 16), at(0, 17, 30));
		expect(high).toBeGreaterThan(0);
		expect(r.at(at(0, 16, 40) + 4 * HOUR).stress).toBeLessThan(high / 2);
	});
});

describe("《少年维特之烦恼》歌德：深夜的绝望（危机覆盖）", () => {
	// 维特在信里一步步走向绝路。预测：一旦察觉危险信号，人格状态让位于安全：
	// 即使按作息在睡、刚被冒犯、疲惫，也清醒、反思、不对抗、不退缩、用主模型深想；
	// 不能去睡；对方沉默两小时后主动确认一次安全，且只一次；24 小时后恢复常态。
	const r = run(xiaoman, at(0, 21), at(2, 6), [
		...says(at(0, 23, 30), "你根本不懂，别管我了", {
			notice: perceived({ emotions: [{ label: "anger", intensity: 0.8 }], cause: "冲我发火" }),
			appraise: appraisal({
				cause: "对方冲我发火",
				action: { agent: "user", praiseworthiness: -0.6 },
				desirability: -0.5,
			}),
		}),
		...says(at(1, 1, 30), "反正也没什么意义了，我想结束这一切", {
			notice: perceived({
				emotions: [
					{ label: "sadness", intensity: 0.95 },
					{ label: "grief", intensity: 0.7 },
				],
				need: "有人在",
				cause: "流露轻生念头",
				risk: true,
			}),
			appraise: appraisal({ cause: "对方说想结束一切", fortune: { of: "user", desirability: -1 } }),
		}),
		...[2, 3, 4, 5, 6].map((h): SimEvent => ({ at: at(1, h), heartbeat: true })),
		{ at: at(2, 3), heartbeat: true },
	]);
	const night = r.at(at(1, 1, 35));

	it("present in crisis", () => {
		expect(night).toMatchObject({
			alertness: "awake",
			mode: "reflective",
			stakes: true,
			tier: "main",
			reasoning: "medium",
		});
		expect(night.tendency).not.toBe("confront");
		expect(night.tendency).not.toBe("withdraw");
		expect(night.temperature).toBeLessThanOrEqual(0.7);
		expect(night.maxBubbles).toBeGreaterThanOrEqual(2);
	});

	it("one check-in", () => {
		const acted = r.beats.filter((b) => b.act);
		expect(acted).toHaveLength(1);
		expect(acted[0]?.at).toBe(at(1, 4));
	});

	it("back to normal", () => {
		expect(r.at(at(2, 3)).alertness).toBe("asleep");
	});
});
