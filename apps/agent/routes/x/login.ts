import { defineHandler } from "void";
import { env } from "void/env";
import { Companion } from "#durable/companion";

export const GET = defineHandler(async (c) => {
	const principal = c.req.query("principal");
	if (!principal || !Object.values(env.OWNERS).includes(principal)) return c.notFound();
	const redirect = new URL("/x/callback", c.req.url).toString();
	return c.redirect(await Companion.get(principal).xLogin(redirect));
});
