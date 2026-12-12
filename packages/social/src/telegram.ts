import type { Published } from "@my-agent/channels";
import { tool, type Tool } from "@my-agent/core";
import * as v from "valibot";
import type { Ledger } from "./ledger";
import { Attached, declined, missing, posting, turnedDown, unfit, WITH_PICTURE } from "./limits";
import { ON_REQUEST, type Quota } from "./quota";
import type { Review } from "./review";

export interface ChannelToolsOptions {
	name: string;
	self: string;
	post: (text: string, image: Blob | null) => Promise<Published>;
	picture: (id: number) => Blob | null;
	ledger: Ledger;
	review: Review;
	quota: Quota;
	clock: () => number;
}

export function channelTools({
	name,
	self,
	post,
	ledger,
	review,
	quota,
	clock,
	picture,
}: ChannelToolsOptions): Tool[] {
	return [
		tool(
			"channel_post",
			`Post in their Telegram channel ${name}, where their followers read. It is their space: post only something of your own you would like their readers to see. One call is one whole post, at most one of your own a day. ${WITH_PICTURE} ${ON_REQUEST} ${posting(self)} If nothing comes to you, do not post.`,
			v.object({ text: v.pipe(v.string(), v.nonEmpty()), picture: Attached }),
			async ({ text, picture: id }) => {
				const bad = unfit(text);
				if (bad) return declined("posted", bad);
				const image = id === null ? null : picture(id);
				if (id !== null && image === null) return declined("posted", missing(id));
				const requested = quota.requested();
				const spent = requested ? null : quota.spent(["channel"], "posted");
				if (spent) return declined("posted", spent);
				const held = await review({
					place: "channel",
					text,
					own: !requested,
				});
				if (held) return declined("posted", `${held}. Let it go, or say it differently`);
				const { id: posted, refused: no } = await post(text, image);
				if (posted === null) return turnedDown("posted", no);
				ledger.record("channel", posted, clock(), requested, text);
				return "posted in the channel";
			},
		),
	];
}
