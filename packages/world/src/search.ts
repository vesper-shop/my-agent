import { clip, tool, untrusted, zone, type Gateway } from "@my-agent/core";
import { ofetch } from "ofetch";
import * as v from "valibot";

const api = ofetch.create({ method: "POST", timeout: 30_000, ignoreResponseError: true });
const COUNT = 5;
const SUMMARY = 800;
const SPENT = [402, 432, 433];
const { day } = zone("Asia/Shanghai");

interface Hit {
	title: string;
	url: string;
	summary: string;
	date: string | null;
}

interface Engine {
	provider: string;
	path: string;
	body: (query: string) => object;
	hit: v.GenericSchema<object, Hit>;
}

const Published = v.nullish(v.string(), null);

const tavily: Engine = {
	provider: "custom-tavily",
	path: "search",
	body: (query) => ({ query, max_results: COUNT, include_published_date: true }),
	hit: v.pipe(
		v.object({
			title: v.string(),
			url: v.string(),
			content: v.string(),
			published_date: Published,
		}),
		v.transform(({ title, url, content, published_date }) => ({
			title,
			url,
			summary: content,
			date: published_date,
		})),
	),
};

const exa: Engine = {
	provider: "custom-exa",
	path: "search",
	body: (query) => ({ query, numResults: COUNT, contents: { highlights: true } }),
	hit: v.pipe(
		v.object({
			title: v.nullish(v.string(), ""),
			url: v.string(),
			highlights: v.array(v.string()),
			publishedDate: Published,
		}),
		v.transform(({ title, url, highlights, publishedDate }) => ({
			title,
			url,
			summary: highlights.join("\n"),
			date: publishedDate,
		})),
	),
};

const deepseek: Engine = {
	provider: "deepseek",
	path: "v1/tools/search",
	body: (query) => ({ query, count: COUNT }),
	hit: v.object({ title: v.string(), url: v.string(), summary: v.string(), date: Published }),
};

const ENGINES = [tavily, exa, deepseek];

async function find(gateway: Gateway, query: string): Promise<Hit[]> {
	for (const { provider, path, body, hit } of ENGINES) {
		const response = await api.raw(`${await gateway.url(provider)}/${path}`, {
			headers: { "cf-aig-authorization": `Bearer ${gateway.token}` },
			body: body(query),
		});
		if (SPENT.includes(response.status)) continue;
		if (!response.ok) throw new Error(`${provider} search answered ${response.status}`);
		return v.parse(v.object({ results: v.array(hit) }), response._data).results;
	}
	throw new Error("Every search engine is out of credit");
}

export const search = (gateway: Gateway) =>
	tool(
		"web_search",
		"Search the web. Use it before answering anything that may have changed since you learned it, with the current year in the query. It returns summaries; read a page with web_fetch when you need more.",
		v.object({ query: v.pipe(v.string(), v.nonEmpty()) }),
		async ({ query }) => {
			const hits = await find(gateway, query);
			if (!hits.length) return "nothing found";
			return untrusted(
				"search",
				hits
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
