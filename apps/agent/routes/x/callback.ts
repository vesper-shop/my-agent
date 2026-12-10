import { defineHandler } from "void";
import { env } from "void/env";
import { Companion } from "#durable/companion";

export const GET = defineHandler(async (c) => {
	const state = c.req.query("state");
	const code = c.req.query("code");
	if (!state || !code) return c.text("X did not send a code", 400);
	const [principal] = state.split(".");
	if (!principal || !Object.values(env.OWNERS).includes(principal)) return c.notFound();
	const redirect = new URL("/x/callback", c.req.url).toString();
	const signed = await Companion.get(principal).xCallback(redirect, state, code);
	return signed.user === null
		? c.text(signed.refused, 403)
		: c.text(`@${signed.user} is signed in to X`);
});
