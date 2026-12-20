import { boolean, defineEnv, json, string, url } from "void/env";

export default defineEnv({
	OWNERS: json<Record<string, string>>(),

	TELEGRAM_BOT_TOKEN: string().optional(),
	TELEGRAM_WEBHOOK_SECRET: string().optional(),

	FEISHU_APP_ID: string().optional(),
	FEISHU_APP_SECRET: string().optional(),
	FEISHU_VERIFICATION_TOKEN: string().optional(),
	FEISHU_ENCRYPT_KEY: string().optional(),

	DISCORD_BOT_TOKEN: string().optional(),

	NMEM_API_URL: url(),
	NMEM_API_KEY: string(),
	NMEM_SPACE: string(),

	CF_AIG_TOKEN: string(),

	X_CLIENT_ID: string().optional(),
	X_CLIENT_SECRET: string().optional(),

	VESPER_TOKEN: string().optional(),

	TELEGRAM_API_ROOT: url().default("https://api.telegram.org"),
	FEISHU_API_BASE: url().default("https://open.feishu.cn/open-apis"),
	DISCORD_API_BASE: url().default("https://discord.com/api/v10"),
	VESPER_API_BASE: url().default("https://noted-this.date"),
	MODEL_API_BASE: url().optional(),
	REPLY_PACING: boolean().default(true),
});
