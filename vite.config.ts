import { defineConfig } from "vite-plus";

export default defineConfig({
	run: {
		cache: true,
	},
	test: {
		coverage: {
			include: ["packages/*/src/**/*.ts", "apps/agent/src/**/*.ts"],
			exclude: ["**/__tests__/**"],
			reporter: ["text"],
		},
		projects: [
			{
				test: {
					name: "unit",
					environment: "node",
					include: ["packages/*/src/**/*.test.ts", "apps/agent/tests/**/*.test.ts"],
				},
			},
			{
				test: {
					name: "bench",
					environment: "node",
					include: ["packages/*/bench/**/*.bench.test.ts"],
				},
			},
			{
				test: {
					name: "e2e",
					environment: "node",
					include: ["apps/agent/e2e/**/*.test.ts"],
					testTimeout: 30_000,
					hookTimeout: 120_000,
				},
			},
		],
	},
	lint: {
		ignorePatterns: ["CLAUDE.md", "dist/**", "**/.void/**", "**/.cloudflare/**"],
		options: {
			typeAware: true,
			typeCheck: true,
		},
	},
	fmt: {
		useTabs: true,
		ignorePatterns: [
			"CLAUDE.md",
			"dist/**",
			"**/.void/**",
			"**/.cloudflare/**",
			"apps/agent/void.lock.json",
		],
	},
});
