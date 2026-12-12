import type { XApi } from "@my-agent/channels";
import { tool, type Tool } from "@my-agent/core";
import * as v from "valibot";
import type { Ledger } from "./ledger";
import type { Review } from "./review";
import { Attached, declined, missing, posting, turnedDown, unfit, WITH_PICTURE } from "./limits";
import { ON_REQUEST, type Quota } from "./quota";

export interface XToolsOptions {
	api: XApi;
	ledger: Ledger;
	review: Review;
	quota: Quota;
	handle: string;
	self: string;
	clock: () => number;
	picture: (id: number) => Blob | null;
}

export function xTools({
	api,
	ledger,
	review,
	quota,
	handle,
	self,
	clock,
	picture,
}: XToolsOptions): Tool[] {
	return [
		tool(
			"tweet",
			`Post on X as yourself (@${handle}). One call is one whole post: never a thread, never a series, never a reply to anyone. At most one of your own a day: something from your day that stands alone and does not talk to them. ${WITH_PICTURE} ${ON_REQUEST} ${posting(self)} If nothing comes to you, do not post.`,
			v.object({ text: v.pipe(v.string(), v.nonEmpty()), picture: Attached }),
			async ({ text, picture: shown }) => {
				const now = clock();
				const bad = unfit(text);
				if (bad) return declined("posted", bad);
				const requested = quota.requested();
				const spent = requested ? null : quota.spent(["post"], "posted");
				if (spent) return declined("posted", spent);
				const image = shown === null ? null : picture(shown);
				if (shown !== null && image === null) return declined("posted", missing(shown));
				const held = await review({
					place: "post",
					text,
					own: !requested,
				});
				if (held) return declined("posted", `${held}. Let it go, or say it differently`);
				const { id, refused: no } = await api.post({ text, image });
				if (id === null) return turnedDown("posted", no);
				ledger.record("post", id, now, requested, text);
				return `posted https://x.com/${handle}/status/${id}`;
			},
		),
	];
}
