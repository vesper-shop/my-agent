import { clip, tool, untrusted, zone, type Gateway } from "@my-agent/core";
import { ofetch } from "ofetch";
import * as v from "valibot";

const api = ofetch.create({ timeout: 30_000 });
const COUNT = 5;
const SUMMARY = 800;
const { day } = zone("Asia/Shanghai");

const Found = v.object({
	results: v.array(
		v.object({
			title: v.string(),
			url: v.string(),
			summary: v.string(),
			date: v.nullable(v.string()),
		}),
	),
});

export const search = (gateway: Gateway) =>
	tool(
		"web_search",
		"Search the web. Use it before answering anything that may have changed since you learned it, with the current year in the query. It returns summaries; read a page with web_fetch when you need more.",
		v.object({ query: v.pipe(v.string(), v.nonEmpty()) }),
		async ({ query }) => {
			const { results } = v.parse(
				Found,
				await api(`${await gateway.url("deepseek")}/v1/tools/search`, {
					method: "POST",
					headers: { "cf-aig-authorization": `Bearer ${gateway.token}` },
					body: { query, count: COUNT },
				}),
			);
			if (!results.length) return "nothing found";
			return untrusted(
				"search",
				results
					.map(({ title, url, summary, date }) =>
						[
							title,
							url,
							...(date === null ? [] : [day(Date.parse(date))]),
							clip(summary, SUMMARY),
						].join("\n"),
					)
					.join("\n\n"),
			);
		},
	);
