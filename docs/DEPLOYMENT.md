# Deployment

Built with Void, deployed as a Worker to our own Cloudflare account.

## Setup

- Node from `.node-version`, pnpm from `packageManager`.
- Run `pnpm test:e2e` after upgrading Void.
- Once, in `apps/agent`: `pnpm exec void connect --platform cloudflare`. Dev uses this login for the remote Workers AI binding.

## Fork

This repository deploys one companion to one account; a fork does not run on secrets alone. Change:

- `apps/agent/void.config.ts`: `routes` names our domain. Use a zone on your account, or drop `routes` and turn `workers_dev` on. The X callback and both webhook URLs below follow it.
- `apps/agent/void.lock.json`: `account_id` is ours. Point it at your account; keep its migrations.
- `apps/agent/src/companion/character.md`: Vesper's persona, with our bot, X, channel and mail. See [Persona](PERSONA.md).
- `apps/agent/src/companion/social.json`: her X handle and the Telegram channel id she posts in.
- `apps/agent/src/companion/follow.json`: the X accounts she reads.
- `packages/stickers/src/catalog.json`: stickers served from our image host.
- `OWNERS`: your own identities.

Outside the repository:

- AI Gateway `default` with the `companion` and `look` routes, their custom providers and Provider Keys, as in [AI Gateway](#ai-gateway). Without them no turn gets an answer.
- A Nowledge Mem server reachable from Workers; `NMEM_*` are required.
- Workers Paid: the free plan's 10 ms CPU per invocation does not fit a turn.
- The Workers Builds trigger in [Deploy](#deploy), the Telegram `setWebhook`, the Discord application in [Discord](#discord) if she talks there, and Email Routing if she reads mail.

## Environment

Declared in `apps/agent/env.ts`. Local values in `apps/agent/.env` (gitignored); production values via `pnpm exec void secret put <KEY>`.

| Key                                                                                                | Purpose                                                                          |
| -------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------- |
| `OWNERS`                                                                                           | Identity → principal, e.g. `{"telegram:123":"me","email:inbox@…":"me"}`          |
| `TELEGRAM_BOT_TOKEN`, `TELEGRAM_WEBHOOK_SECRET`                                                    | Telegram bot; the secret is `setWebhook`'s `secret_token`                        |
| `FEISHU_APP_ID`, `FEISHU_APP_SECRET`, `FEISHU_VERIFICATION_TOKEN`, `FEISHU_ENCRYPT_KEY` (optional) | Feishu custom app                                                                |
| `DISCORD_BOT_TOKEN` (optional)                                                                     | Discord bot; without it the gateway cron does nothing                            |
| `NMEM_API_URL`, `NMEM_API_KEY`, `NMEM_SPACE`                                                       | Nowledge Mem and the Companion's own space                                       |
| `CF_AIG_TOKEN`                                                                                     | AI Gateway token for chat and the appetite meters                                |
| `X_CLIENT_ID`, `X_CLIENT_SECRET` (optional)                                                        | OAuth 2.0 client of her X app; without them, no X tools                          |
| `VESPER_TOKEN` (optional)                                                                          | Their my-auth personal token (`mat_`) for Vesper; without it, no `their_journal` |
| `TELEGRAM_API_ROOT`, `FEISHU_API_BASE`, `DISCORD_API_BASE`, `MODEL_API_BASE`, `REPLY_PACING`       | Defaults; e2e points them at mocks and turns pacing off                          |

A channel without its keys answers 404. A group or channel id in `OWNERS` makes it its own relationship. `character.md`, `follow.json`, `social.json` and the sticker catalog are bundled at build time.

## X

She posts as the handle `social.json`'s `x` gives her principal, through X API v2 with an OAuth 2.0 user token. In the developer console: Web App (confidential client), Read and write, callback `https://agent.yiming1234.cn/x/callback`. Put the client id and secret with `void secret put`, send `/x` to the bot from an owner's Telegram account, open the link it answers with and sign in as her; the callback refuses any other account. The Companion stores and refreshes the tokens; sign in again if the chain breaks. Reading X stays free: FxTwitter, then vxTwitter, then oEmbed.

API: [authorization code with PKCE](https://docs.x.com/fundamentals/authentication/oauth-2-0/authorization-code), [create post](https://docs.x.com/x-api/posts/create-post), [upload media](https://docs.x.com/x-api/media/upload-media).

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
  -d 'allowed_updates=["message","message_reaction","chat_join_request","chat_member"]'
```

For comments on channel posts, link a discussion group, make the bot its admin and add the channel id to `OWNERS`.

To review who joins, give the bot the channel's "Add subscribers" and "Ban users" rights (`/remove` does not ban) and share an invite link with "Request admin approval" on. `social.json` names the channel by its numeric id, so posting survives it turning private or public.

Each Worker instance registers `COMMANDS` as a menu for the chats of Telegram users in `OWNERS` (`telegram:<user id>`) on its first webhook.

## Feishu

- Events: `https://agent.yiming1234.cn/webhooks/feishu`, subscribed to `im.message.receive_v1` and `im.message.reaction.created_v1`.
- Scopes: direct messages, `im:resource`, `im:message.reactions:write_only`, `im:message.reactions:read`, and recalling the bot's messages.

API: [tenant_access_token](https://open.feishu.cn/document/server-docs/authentication-management/access-token/tenant_access_token_internal), [receiving events](https://open.feishu.cn/document/server-docs/event-subscription-guide/event-subscription-configure-/encrypt-key-encryption-configuration-case) (token, signature, encryption), [`im.message.receive_v1`](https://open.feishu.cn/document/server-docs/im-v1/message/events/receive), [send](https://open.feishu.cn/document/server-docs/im-v1/message/create) and [reply](https://open.feishu.cn/document/server-docs/im-v1/message/reply), [message content](https://open.feishu.cn/document/server-docs/im-v1/message-content-description/create_json), [upload image](https://open.feishu.cn/document/server-docs/im-v1/image/create), [add reaction](https://open.feishu.cn/document/server-docs/im-v1/message-reaction/create).

## Discord

Discord sends messages only over its Gateway, so there is no webhook URL to set ([DISCORD.md](DISCORD.md)). In the Developer Portal:

- **Bot**: reset the token and put it with `void secret put DISCORD_BOT_TOKEN`. Under Privileged Gateway Intents turn on Message Content; without it the Gateway refuses the bot (`4014`) and it retries hourly.
- **OAuth2**: invite with the `bot` scope and View Channels, Send Messages, Send Messages in Threads, Read Message History, Add Reactions and Attach Files. A user can DM the bot once they share a server with it.

`OWNERS` takes `discord:<user id>` (Developer Mode → Copy User ID) and, for a channel that is its own relationship, `discord:<channel id>`.

The `crons/discord.ts` trigger runs every minute; after a deploy the Gateway resumes within a minute and Discord replays what it missed. The `Discord` object stays in memory while the socket is open: about 324,000 GB-s a month (128 MB, always on) of the 400,000 Workers Paid includes, and the cron adds 43,200 requests to the object.

## Mail

`inbox@vesper.yiming1234.cn` is hers and receive-only: no `email.from`, so Void sets up no sending. Routing is on the `vesper` subdomain; the apex keeps its Aliyun MX. Once, after the first deploy:

```bash
cf email-routing enable --zone <zone-id> --name vesper.yiming1234.cn
cf email-routing rules create --zone <zone-id> --body '{"enabled":true,"matchers":[{"type":"literal","field":"to","value":"inbox@vesper.yiming1234.cn"}],"actions":[{"type":"worker","value":["my-agent"]}]}'
```

`OWNERS` needs `email:inbox@vesper.yiming1234.cn`. Mail is not stored, so to confirm a forwarding request, point the rule at a verified address (`cf email-routing rules update … --actions [{"type":"forward",…}]`), confirm, then point it back at the Worker.

## AI Gateway

`IMAGES` re-encodes pictures for `look` (Free: 5,000 transformations a month, never billed).

Gateway `default` has two dynamic routes. `companion`, for every turn (text only): OpenCode Go → Command Code, both `deepseek-v4-pro`, no retries. `look`, for describing an image: Command Code `deepseek/deepseek-v4.1-flash`, which reads images. Called on `/compat` with `CF_AIG_TOKEN`, since the AI binding skips custom providers (`custom-<slug>`). Upstream keys live in Provider Keys. `web_search` goes through the same gateway: Tavily (`custom-tavily`, 1,000 free searches a month), then Exa (`custom-exa`, $10 free a month), then DeepSeek's [Search API](https://api-docs.deepseek.com/guides/search/), the only thing paid from the DeepSeek balance. A provider out of credit answers 402, 432 or 433 and the next one is asked, so leave pay-as-you-go off at Tavily and auto recharge off at Exa.

Command Code refuses a request without a session ID (400 `session_id_required`, from 2026-12-23). Every model call therefore sends `x-session-affinity`: the conversation's own ID for a turn, a fresh UUID for an image or a join chat.

Gateway logs: 100,000 kept, oldest deleted first.

Command Code's usage (`/v1/billing/credits`) is read through a second custom provider, `commandcode-api` (`https://api.commandcode.ai/v1`). Its key is the `default_commandcode_default` secret duplicated as `default_commandcode-api_default`.
