# AGENTS

Entry point for agents and maintainers working in this repository.

## Project Summary

`my-agent` is a cloud-hosted emotional-companion assistant. It runs on Cloudflare Workers through [Void](https://void.cloud), keeps each relationship in its own Durable Object, and talks to the user over Telegram, Feishu and Discord. The persona core — character, inner state, multi-layer memory and behaviour policy — is the heart of the project and lives in a platform-free package.

## Read These First

- Architecture: [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md)
- Deployment: [docs/DEPLOYMENT.md](docs/DEPLOYMENT.md)
- Telegram's places, threads and replies: [docs/TELEGRAM.md](docs/TELEGRAM.md)
- Discord's Gateway, places and sending: [docs/DISCORD.md](docs/DISCORD.md)
- Persona design (under discussion): [docs/PERSONA.md](docs/PERSONA.md)

## Commands

Run everything from the repository root; the toolchain is Vite+ (`vp`).

```bash
pnpm dev       # Void dev server with the local Workers runtime
pnpm build     # Production build
pnpm deploy    # Build and deploy to our Cloudflare account
pnpm check     # Void codegen, then vp check: format, lint, type check
pnpm test      # Unit tests (vp test --project unit)
pnpm coverage  # Unit tests with v8 coverage; fails when any file in packages/*/src or apps/agent/src is below 80%
pnpm test:e2e  # E2E: real `vp dev` + mock Telegram/Feishu/Discord/model/Nowledge Mem
pnpm format    # vp fmt
```

## Working Expectations

- Packages stay platform-free: no `void/*` or `cloudflare:*` imports, no env reads; they take config as arguments. `apps/agent` only wires env, routes, crons and the Durable Objects together, so new logic goes into a package, not under `apps/agent/src`.
- `packages/persona` also must not import channels. The app passes it plain data.
- Do not design or change the persona core without discussing it with the owner first; see docs/PERSONA.md.
- Each platform is its own package (`telegram`, `feishu`, `discord`, `x`) and owns its protocol completely (verify, parse, send, and Discord's Gateway) behind the `Channel` interface from `channels`; the Durable Objects and routes never see channel payloads. Read docs/TELEGRAM.md before changing how a Telegram message is placed, docs/DISCORD.md for Discord.
- Import across app directories through the `#` subpath aliases in `apps/agent/package.json`, not `../../`.
- Prefer moderate, Workers-friendly dependencies and mind the Workers plan limits (bundle size, CPU time). Node-only SDKs need a size and compatibility check first.
- Outbound HTTP goes through one client per API: grammY `Api` for Telegram, the `ofetch` instance in `packages/feishu/src/index.ts` for Feishu, the one in `packages/discord/src/index.ts` for Discord. Do not scatter raw `fetch` calls.
- Tests: pure logic gets unit tests in `apps/agent/tests` or `packages/*/src/**`; behaviour across webhook → Durable Object → channel gets an e2e case in `apps/agent/e2e`.
- Keep code plain: no speculative abstractions or options nobody uses.
- Errors and log messages are written in English.
- Do not edit generated files: `.void/`, `.cloudflare/`, `dist/`.

## Change Checklist

1. Run `pnpm check`, `pnpm test` and `pnpm test:e2e`.
2. Directory responsibilities, data flow or bindings changed → update docs/ARCHITECTURE.md.
3. Env, secrets or deployment changed → update docs/DEPLOYMENT.md and `apps/agent/env.ts`.
