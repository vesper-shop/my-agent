import { defineConfig } from "void/config";

export default defineConfig({
	target: "cloudflare",
	cloudflare: {
		name: "my-agent",
		compatibility_date: "2026-11-30",
		compatibility_flags: ["nodejs_compat"],
		upload_source_maps: true,
		workers_dev: false,
		preview_urls: false,
		routes: [
			{ pattern: "agent.yiming1234.cn", custom_domain: true },
			{ pattern: "agent.you-find.me", custom_domain: true },
		],
		analytics: { binding: "ANALYTICS_SQL", remote: true },
		images: { binding: "IMAGES" },
		observability: {
			logs: { enabled: true, invocation_logs: true },
			traces: { enabled: true },
			issues: { enabled: true },
		},
	},
});
