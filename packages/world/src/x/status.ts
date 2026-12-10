import { ofetch } from "ofetch";
import * as v from "valibot";

export interface Status {
	author: string;
	text: string;
	quote: { author: string; text: string } | null;
	media: ("photo" | "video" | "gif")[];
	views: number | null;
	article: string | null;
}

const STATUS_LINK =
	/https?:\/\/(?:www\.|mobile\.)?(?:x|twitter|fxtwitter|vxtwitter|fixupx|fixvx)\.com\/(\w{1,15})\/status\/(\d+)/g;
const Link = v.tuple([v.string(), v.string(), v.string()]);

const Media = v.picklist(["photo", "video", "gif"]);
const FxStatus = v.object({
	text: v.string(),
	author: v.object({ screen_name: v.string() }),
	quote: v.optional(v.object({ text: v.string(), author: v.object({ screen_name: v.string() }) })),
	media: v.optional(v.object({ all: v.optional(v.array(v.object({ type: Media }))) })),
	views: v.nullish(v.number(), null),
	article: v.optional(v.object({ title: v.string() })),
});
const Fx = v.object({ tweet: FxStatus });
const Vx = v.object({
	text: v.string(),
	user_screen_name: v.string(),
	qrt: v.nullable(v.object({ text: v.string(), user_screen_name: v.string() })),
	media_extended: v.array(
		v.object({
			type: v.pipe(
				v.picklist(["image", "video", "gif"]),
				v.transform((t) => (t === "image" ? "photo" : t)),
			),
		}),
	),
});
const OEmbed = v.object({ author_url: v.string(), html: v.string() });
const Paragraph = v.tuple([v.string(), v.string()]);

const Entity = v.picklist(["&amp;", "&lt;", "&gt;", "&quot;", "&#39;"]);
const ENTITIES: Record<v.InferOutput<typeof Entity>, string> = {
	"&amp;": "&",
	"&lt;": "<",
	"&gt;": ">",
	"&quot;": '"',
	"&#39;": "'",
};

export const statusLinks = (text: string) =>
	Array.from(text.matchAll(STATUS_LINK), (match) => {
		const [, handle, id] = v.parse(Link, match);
		return { handle, id };
	});

function unembed(html: string): string {
	const [, paragraph] = v.parse(Paragraph, /<p[^>]*>([\s\S]*?)<\/p>/.exec(html));
	return paragraph
		.replace(/<br\s*\/?>/g, "\n")
		.replace(/<[^>]+>/g, "")
		.replace(/&(?:amp|lt|gt|quot|#39);/g, (e) => ENTITIES[v.parse(Entity, e)]);
}

export function createStatus() {
	const statusClient = (baseURL: string) =>
		ofetch.create({
			baseURL,
			timeout: 10_000,
			retry: 0,
			headers: { "User-Agent": "CompanionBot/1.0" },
		});
	const fx = statusClient("https://api.fxtwitter.com");
	const vx = statusClient("https://api.vxtwitter.com");
	const oembed = statusClient("https://publish.x.com");
	const tiers: ((handle: string, id: string) => Promise<Status>)[] = [
		async (handle, id) => {
			const { tweet } = v.parse(Fx, await fx(`/${handle}/status/${id}`));
			return {
				author: tweet.author.screen_name,
				text: tweet.text,
				quote: tweet.quote
					? { author: tweet.quote.author.screen_name, text: tweet.quote.text }
					: null,
				media: tweet.media && tweet.media.all ? tweet.media.all.map((m) => m.type) : [],
				views: tweet.views,
				article: tweet.article ? tweet.article.title : null,
			};
		},
		async (handle, id) => {
			const status = v.parse(Vx, await vx(`/${handle}/status/${id}`));
			return {
				author: status.user_screen_name,
				text: status.text,
				quote: status.qrt ? { author: status.qrt.user_screen_name, text: status.qrt.text } : null,
				media: status.media_extended.map((m) => m.type),
				views: null,
				article: null,
			};
		},
		async (handle, id) => {
			const embed = v.parse(
				OEmbed,
				await oembed("/oembed", {
					query: { url: `https://x.com/${handle}/status/${id}`, omit_script: "true" },
				}),
			);
			return {
				author: embed.author_url.replace(/^.*\//, ""),
				text: unembed(embed.html),
				quote: null,
				media: [],
				views: null,
				article: null,
			};
		},
	];
	return async function status(handle: string, id: string): Promise<Status> {
		const errors: Error[] = [];
		for (const tier of tiers) {
			const read = await tier(handle, id).then(
				(status) => ({ status, error: null }),
				(error: Error) => ({ status: null, error }),
			);
			if (read.status) return read.status;
			errors.push(read.error);
		}
		throw new AggregateError(errors, `Cannot read X status ${id}`);
	};
}
