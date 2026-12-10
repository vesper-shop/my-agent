import { tool } from "@my-agent/core";
import { ofetch } from "ofetch";

const api = ofetch.create({ timeout: 10_000 });
import * as v from "valibot";

export interface Story {
	id: string;
	title: string;
	summary: string;
	source: string;
	url: string;
	at: number;
}

const Daily = v.object({
	report: v.object({
		date: v.string(),
		generatedAt: v.pipe(v.string(), v.isoTimestamp()),
		sections: v.array(
			v.object({
				label: v.string(),
				items: v.array(
					v.object({
						title: v.string(),
						summary: v.string(),
						source: v.object({ name: v.string() }),
						links: v.object({ original: v.string() }),
					}),
				),
			}),
		),
	}),
});

export async function daily(): Promise<{ date: string; stories: Story[] }> {
	const { report } = v.parse(Daily, await api("https://aihot.news/api/v1/dailies/latest"));
	return {
		date: report.date,
		stories: report.sections.flatMap((section, s) =>
			section.items.map((item, i) => ({
				id: `${report.date}:${s}:${i}`,
				title: item.title.trim(),
				summary: item.summary.trim(),
				source: item.source.name.trim(),
				url: item.links.original,
				at: Date.parse(report.generatedAt),
			})),
		),
	};
}

export const aiNews = tool(
	"ai_news",
	"Read today's AI news digest (AIHOT): headline, one-line summary and source of each story.",
	v.object({}),
	async () => {
		const { date, stories } = await daily();
		return [
			`${date} AI 日报`,
			...stories.map((s) => `- ${s.title}（${s.source}）：${s.summary}`),
		].join("\n");
	},
);
