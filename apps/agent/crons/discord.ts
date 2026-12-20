import { defineScheduled } from "void";
import { env } from "void/env";
import { Discord } from "#durable/discord";

export const cron = "* * * * *";

export default defineScheduled(async () => {
	if (env.DISCORD_BOT_TOKEN) await Discord.get("gateway").keep();
});
