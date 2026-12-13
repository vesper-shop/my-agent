import { defineMiddleware } from "void";
import { env } from "void/env";
import { bearerAuth } from "hono/bearer-auth";
import { createVesper } from "@my-agent/vesper";

declare module "void" {
	interface CloudContextVariables {
		principal: string;
	}
}

export default defineMiddleware(
	bearerAuth({
		async verifyToken(token, c) {
			const holder = await createVesper({ base: env.VESPER_API_BASE, token }).holder();
			const principal =
				holder?.role === "owner" ? env.OWNERS[`vesper:${holder.workspace}`] : undefined;
			if (!principal) return false;
			c.set("principal", principal);
			return true;
		},
	}),
);
