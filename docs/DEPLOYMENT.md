# Deployment

Built with Void, deployed as a Worker to our own Cloudflare account.

## Setup

- Node from `.node-version`, pnpm from `packageManager`.
- Run `pnpm test:e2e` after upgrading Void.
- Once, in `apps/agent`: `pnpm exec void connect --platform cloudflare`. Dev uses this login for the remote Workers AI binding.

## Environment

Declared in `apps/agent/env.ts`. Local values in `apps/agent/.env` (gitignored); production values via `pnpm exec void secret put <KEY>`.

| Key                                                                                                | Purpose                                                                          |
| -------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------- |
| `OWNERS`                                                                                           | Identity → principal, e.g. `{"telegram:123":"me","email:inbox@…":"me"}`          |
| `TELEGRAM_BOT_TOKEN`, `TELEGRAM_WEBHOOK_SECRET`                                                    | Telegram bot; the secret is `setWebhook`'s `secret_token`                        |
| `FEISHU_APP_ID`, `FEISHU_APP_SECRET`, `FEISHU_VERIFICATION_TOKEN`, `FEISHU_ENCRYPT_KEY` (optional) | Feishu custom app                                                                |
| `NMEM_API_URL`, `NMEM_API_KEY`, `NMEM_SPACE`                                                       | Nowledge Mem and the Companion's own space                                       |
| `CF_AIG_TOKEN`                                                                                     | AI Gateway token for chat and the appetite meters                                |
| `X_CLIENT_ID`, `X_CLIENT_SECRET` (optional)                                                        | OAuth 2.0 client of her X app; without them, no X tools                          |
| `VESPER_TOKEN` (optional)                                                                          | Their my-auth personal token (`mat_`) for Vesper; without it, no `their_journal` |
| `TELEGRAM_API_ROOT`, `FEISHU_API_BASE`, `MODEL_API_BASE`, `REPLY_PACING`                           | Defaults; e2e points them at mocks and turns pacing off                          |

A channel without its keys answers 404. A group or channel id in `OWNERS` makes it its own relationship. `character.md`, `follow.json`, `social.json` and the sticker catalog are bundled at build time.

## X

She posts as the handle `social.json`'s `x` gives her principal, through X API v2 with an OAuth 2.0 user token. In the developer console: Web App (confidential client), Read and write, callback `https://agent.yiming1234.cn/x/callback`. Put the client id and secret with `void secret put`, send `/x` to the bot from an owner's Telegram account, open the link it answers with and sign in as her; the callback refuses any other account. The Companion stores and refreshes the tokens; sign in again if the chain breaks. Reading X stays free: FxTwitter, then vxTwitter, then oEmbed.

`social.json`'s `channel` names the Telegram channel she may post in; make the bot its admin with the right to post. Public posts need Jev, so with `MODEL_API_BASE` set (e2e) the publish gate holds everything.

## Deploy

Every push to `main` deploys through Cloudflare Workers Builds. Its trigger runs `pnpm check && pnpm test && pnpm test:e2e && pnpm build`, so a failing check or test stops the deploy, then `pnpm exec cf deploy --prebuilt --force` in `apps/agent`. `--force` lets the upload pass after a secret change marks the Worker as edited through the API; secrets survive every deploy. The trigger lives in Cloudflare, not in this repository. GitHub Actions (`commit-ci.yml`) runs on pull requests only.

To deploy by hand, run `pnpm build`, then `pnpm exec cf deploy --prebuilt` in `apps/agent`; `void deploy` cannot upload `ANALYTICS_SQL` while the Worker has secrets. Do not deploy by hand while a pushed commit is building. Set secrets with `void secret put`.

A busy Durable Object keeps its old code for up to 5 minutes; to switch at once, create a deployment of the new version with `--durable-objects-code-update-mode immediate`.

Commit `apps/agent/void.lock.json`; never reorder or delete its migrations.

## Telegram

```bash
curl "https://api.telegram.org/bot$TELEGRAM_BOT_TOKEN/setWebhook" \
  -d url=https://agent.yiming1234.cn/webhooks/telegram \
  -d secret_token=$TELEGRAM_WEBHOOK_SECRET \
  -d 'allowed_updates=["message","message_reaction","chat_join_request"]'
```

For comments on channel posts, link a discussion group, make the bot its admin and add the channel id to `OWNERS`.

To review who joins, give the bot the channel's "Add subscribers" right and share an invite link with "Request admin approval" on. `social.json` names the channel by its numeric id, so posting keeps working when it turns private or public.

Telegram users in `OWNERS` (`telegram:<user id>`) can run `/status`, `/help`, `/x`, `/members [filter]` and `/reset <TG id>`. Each Worker instance registers them as a command menu for those users' chats only, on its first webhook.

## Feishu

- Events: `https://agent.yiming1234.cn/webhooks/feishu`, subscribed to `im.message.receive_v1` and `im.message.reaction.created_v1`.
- Scopes: direct messages, `im:resource`, `im:message.reactions:write_only`, `im:message.reactions:read`, and recalling the bot's messages.

## Mail

`inbox@vesper.yiming1234.cn` is hers and receive-only: no `email.from`, so Void sets up no sending. Routing is on the `vesper` subdomain; the apex keeps its Aliyun MX. Once, after the first deploy:

```bash
cf email-routing enable --zone <zone-id> --name vesper.yiming1234.cn
cf email-routing rules create --zone <zone-id> --body '{"enabled":true,"matchers":[{"type":"literal","field":"to","value":"inbox@vesper.yiming1234.cn"}],"actions":[{"type":"worker","value":["my-agent"]}]}'
```

`OWNERS` needs `email:inbox@vesper.yiming1234.cn`. Mail is not stored, so to confirm a forwarding request, point the rule at a verified address (`cf email-routing rules update … --actions [{"type":"forward",…}]`), confirm, then point it back at the Worker.

## AI Gateway

`IMAGES` re-encodes pictures for `look` (Free: 5,000 transformations a month, never billed).

Gateway `default` has two dynamic routes. `companion`, for every turn: OpenCode Go `deepseek-v4-pro` → DeepSeek `deepseek-v4-pro` (no retries for either) → Command Code `deepseek/deepseek-v4-pro` → Command Code `deepseek/deepseek-v4.1-flash`. Command Code comes last because it alone serves the vision model `look` needs, so its quota is kept for that. `look`, only for describing an image: Command Code `deepseek/deepseek-v4-flash-vision-exp`; no provider offers a v4.1 vision model yet. Called on `/compat` with `CF_AIG_TOKEN`, since the AI binding skips custom providers (`custom-<slug>`). Upstream keys live in Provider Keys.

Gateway logs: 100,000 kept, oldest deleted first.

Command Code's balance and usage windows (`/v1/billing/credits`) sit outside its `/provider/v1` API, so Appetite reads them through a second custom provider, `commandcode-api` with base URL `https://api.commandcode.ai/v1`, which carries the same Command Code key in Provider Keys.
