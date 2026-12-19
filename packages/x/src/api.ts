import { ofetch } from "ofetch";
import * as v from "valibot";
import type { Published } from "@my-agent/channels";
import type { XSession } from "./session";

export interface Draft {
	text: string;
	image: Blob | null;
}

export interface XApi {
	post(draft: Draft): Promise<Published>;
}

const BASE = "https://api.x.com/2";
const REFUSED = [400, 403, 404, 409, 429];

const Created = v.object({ data: v.object({ id: v.string() }) });
const Problem = v.object({
	title: v.nullish(v.string(), null),
	detail: v.nullish(v.string(), null),
});

export function createXApi(session: XSession): XApi {
	const api = ofetch.create({ timeout: 10_000, ignoreResponseError: true });

	async function send<T extends v.GenericSchema>(
		path: string,
		body: object | FormData,
		schema: T,
	): Promise<{ data: v.InferOutput<T>; refused: null } | { data: null; refused: string }> {
		const { access } = await session.token();
		const response = await api.raw(`${BASE}${path}`, {
			method: "POST",
			headers: { Authorization: `Bearer ${access}` },
			body,
		});
		if (response.ok) return { data: v.parse(schema, response._data), refused: null };
		if (!REFUSED.includes(response.status))
			throw new Error(`X ${path} answered ${response.status}`);
		const { title, detail } = v.parse(Problem, response._data);
		return { data: null, refused: detail ? detail : title ? title : `status ${response.status}` };
	}

	async function upload(image: Blob): Promise<Published> {
		const form = new FormData();
		form.append("media", image, "picture.jpg");
		form.append("media_category", "tweet_image");
		const answer = await send("/media/upload", form, Created);
		return answer.data === null
			? { id: null, refused: answer.refused }
			: { id: answer.data.data.id, refused: null };
	}

	return {
		async post({ text, image }) {
			const uploaded = image === null ? null : await upload(image);
			if (uploaded !== null && uploaded.id === null) return uploaded;
			const answer = await send(
				"/tweets",
				{
					text,
					...(uploaded === null ? {} : { media: { media_ids: [uploaded.id] } }),
				},
				Created,
			);
			return answer.data === null
				? { id: null, refused: answer.refused }
				: { id: answer.data.data.id, refused: null };
		},
	};
}
