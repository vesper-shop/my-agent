import { DurableObject } from "cloudflare:workers";
import { defineDurableObject } from "void/durable";
import type { CloudBindings } from "void/handler";
import * as v from "valibot";
import { GatewayState, type Gateway } from "@my-agent/discord";
import { discord } from "#channels";
import { receive } from "#ingress";

class DiscordObject extends DurableObject<CloudBindings> {
	private gateway: Gateway | null = null;

	async keep() {
		if (!this.gateway)
			this.gateway = discord().gateway(
				{
					load: () =>
						v.parse(
							v.nullish(GatewayState, { session: null, held: null }),
							this.ctx.storage.kv.get("gateway"),
						),
					save: (state) => this.ctx.storage.kv.put("gateway", state),
				},
				receive,
			);
		await this.gateway.keep();
	}
}

export const Discord = defineDurableObject({ name: "discord", class: DiscordObject });
export default Discord;
