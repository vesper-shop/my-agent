import type { Published } from "@my-agent/channels";
import type { XApi } from "@my-agent/x";
import type { Decide } from "@my-agent/decide";
import type { Module, Sql, Tool } from "@my-agent/core";
import { createLedger } from "./ledger";
import { createQuota } from "./quota";
import { createReview } from "./review";
import { posting } from "./limits";
import { channelTools } from "./telegram";
import { xTools } from "./x";

export { weight } from "./limits";

export type Place = "direct" | "group";

const AWAY: Record<Place, string> = {
	direct: "in a direct chat",
	group: "in a group chat; here you only answer with send",
};

const only = (place: () => Place, allowed: Place[], tools: Tool[]): Tool[] =>
	tools.map((t) => ({
		...t,
		execute: async (args) => {
			const here = place();
			return allowed.includes(here)
				? t.execute(args)
				: `not done: ${t.name} is not for this moment, you are ${AWAY[here]}`;
		},
	}));

export interface SocialOptions {
	sql: Sql;
	decide: Decide | null;
	answering: () => boolean;
	them: () => Promise<string[]>;
	clock: () => number;
	self: string;
	timezone: string;
	x: { api: XApi; handle: string } | null;
	channel: { name: string; post: (text: string, image: Blob | null) => Promise<Published> } | null;
	picture: (id: number) => Blob | null;
	place: () => Place;
}

export interface Social extends Module {
	mine(origin: string): boolean;
	open(): string[];
	recent(): string[];
}

export function createSocial({
	sql,
	decide,
	answering,
	them,
	clock,
	timezone,
	self,
	x,
	channel,
	place,
	picture,
}: SocialOptions): Social {
	const ledger = createLedger(sql);
	const review = createReview(decide, them, ledger.recent);
	const quota = createQuota(ledger, answering, clock, timezone);
	const shared = { ledger, review, quota, clock, picture };
	return {
		name: "social",
		prompt: x || channel ? () => posting(self) : null,
		brief: null,
		tools: [
			...only(place, ["direct"], x ? xTools({ ...shared, api: x.api, handle: x.handle }) : []),
			...only(place, ["direct"], channel ? channelTools({ ...shared, ...channel }) : []),
		],
		mine: (origin) => ledger.mine("channel", origin),
		recent: ledger.recent,
		open: () => [
			...(x && quota.free(["post"]) ? [`X（@${x.handle}，用 tweet）`] : []),
			...(channel && quota.free(["channel"]) ? [`频道 ${channel.name}（用 channel_post）`] : []),
		],
	};
}
