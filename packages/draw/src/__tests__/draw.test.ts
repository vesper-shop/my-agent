import { describe, expect, it } from "vite-plus/test";
import { nodeSql, toolNamed } from "@my-agent/core/testing";
import { createDraw } from "../index";

const DAY = 86_400_000;

function setup(here: boolean) {
	let now = Date.UTC(2026, 11, 1, 4);
	const prompts: string[] = [];
	const shown: string[] = [];
	const draw = createDraw({
		sql: nodeSql(),
		clock: () => now,
		timezone: "Asia/Shanghai",
		generate: async (prompt) => {
			prompts.push(prompt);
			return new Blob([`jpeg ${prompts.length}`], { type: "image/jpeg" });
		},
		show: async (image, text, to) => void shown.push(`${await image.text()} ${text} ${to}`),
		here: () => here,
	});
	const make = toolNamed(draw.tools, "draw");
	const show = (picture: number) =>
		toolNamed(draw.tools, "show_picture").execute({ picture, to: 3 });
	return { draw, make, show, prompts, shown, tick: (ms: number) => (now += ms) };
}

describe("draw", () => {
	it("keeps a doodle until it is shown", async () => {
		const { make, show, prompts, shown } = setup(true);
		expect(
			await make.execute({
				what: "a cat on a windowsill",
				about: "窗台上的猫",
				style: "doodle",
				shot: "close-up",
			}),
		).toBe("picture 1 is ready; nobody has seen it yet");
		expect(prompts[0]).toMatch(/^a cat on a windowsill\. An adorable doodle/);
		expect(prompts[0]).toMatch(/Drawn big, filling most of the paper\.$/);
		expect(shown).toEqual([]);
		expect(await show(1)).toBe("picture sent");
		expect(shown).toEqual(["jpeg 1 （画了一张简笔画：窗台上的猫） 3"]);
		expect(await show(2)).toBe("no picture 2; draw one first");
	});

	it("pixel", async () => {
		const { make, show, prompts, shown } = setup(true);
		await make.execute({
			what: "a rainy street at night",
			about: "雨夜的街",
			style: "pixel",
			shot: "close-up",
		});
		expect(prompts[0]).toMatch(
			/^a rainy street at night\. Pixel art scaled up from a 128 by 128 image/,
		);
		expect(prompts[0]).toContain("16-colour palette");
		expect(prompts[0]).toMatch(/game sprite portrait.*\.$/);
		await show(1);
		expect(shown).toEqual(["jpeg 1 （画了一张像素画：雨夜的街） 3"]);
	});

	it("photo", async () => {
		const { make, show, prompts, shown } = setup(true);
		await make.execute({
			what: "a bowl of beef noodles",
			about: "今天的牛肉面",
			style: "photo",
			shot: "close-up",
		});
		expect(prompts[0]).toMatch(/^a bowl of beef noodles\. A raw, unedited iPhone photo/);
		expect(prompts[0]).toContain("nobody in the frame");
		expect(prompts[0]).toContain("Close-up from about 20 cm away");
		await show(1);
		expect(shown).toEqual(["jpeg 1 （拍了一张照片：今天的牛肉面） 3"]);
	});

	it("draws anywhere, shows only in a chat, hands pictures to posts", async () => {
		const { draw, make, show, shown } = setup(false);
		await make.execute({ what: "x", about: "x", style: "doodle", shot: "close-up" });
		expect(await show(1)).toBe("pictures only show in a chat; put it in a post instead");
		expect(shown).toEqual([]);
		expect(await draw.picture(1)?.text()).toBe("jpeg 1");
		expect(draw.picture(2)).toBeNull();
	});

	it("daily limit, and forgets pictures after a week", async () => {
		const { draw, make, prompts, tick } = setup(true);
		const once = () =>
			make.execute({ what: "a star", about: "星星", style: "pixel", shot: "close-up" });
		for (let i = 0; i < 5; i++) expect(await once()).toContain("is ready");
		expect(await once()).toBe("already made 5 pictures today; say it in words instead");
		expect(prompts).toHaveLength(5);
		tick(DAY);
		expect(await once()).toBe("picture 6 is ready; nobody has seen it yet");
		tick(7 * DAY);
		await once();
		expect(draw.picture(1)).toBeNull();
		expect(draw.picture(7)).not.toBeNull();
	});

	it("shot", async () => {
		const { make, prompts } = setup(true);
		await make.execute({ what: "a desk", about: "书桌", style: "photo", shot: "overhead" });
		expect(prompts[0]).toContain("Shot straight down from above");
		await expect(
			make.execute({ what: "x", about: "x", style: "photo", shot: "dutch" }),
		).rejects.toThrow("Invalid draw");
	});

	it("rejects bad style", async () => {
		const { make } = setup(true);
		await expect(
			make.execute({ what: "x", about: "x", style: "oil", shot: "close-up" }),
		).rejects.toThrow("Invalid draw");
	});
});
