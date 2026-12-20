# Discord

How Discord delivers messages and how `packages/discord` maps them. Each fact is checked against the API docs (`discord/discord-api-docs`, December 2026).

## Receiving: the Gateway

Discord pushes messages, reactions and DMs only over the Gateway, a WebSocket the bot keeps open. HTTP gives no way in: Webhook Events carry only app authorization, entitlements, lobby and Social SDK messages, and the Interactions endpoint only slash commands and components. So Discord has no webhook route here.

- The `Discord` Durable Object (`apps/agent/durable-objects/discord.ts`) holds the socket; `crons/discord.ts` calls its `keep` every minute, which connects only when no socket is open. Outbound WebSockets never hibernate, and an open socket and the heartbeat timers keep the object in memory, so it is billed for wall time around the clock.
- The lifecycle is Discord's: Hello gives `heartbeat_interval`; the first heartbeat waits `interval × random`, then one every interval with the last sequence; no ACK before the next beat means a dead socket, so it is dropped and resumed. Identify once, then keep `session_id`, `resume_gateway_url` and `seq` in the object's storage. Reconnect (op 7) and ordinary closes resume on `resume_gateway_url` at once; a deploy or eviction resumes on the next cron. Resuming replays missed events.
- Invalid Session (op 9) with `d: false` drops the session and leaves the next identify to the cron, past the 1–5 s Discord asks to wait; closes `4007` and `4009` drop it too, so the reconnect identifies again. A new session starts from `GET /gateway/bot`.
- Closes `4004`, `4010`–`4014` mean the token, shard, version or intents are wrong. Discord resets a token after 1,000 identifies a day, so the gateway then waits an hour before trying again.

## Intents

`GUILD_MESSAGES`, `GUILD_MESSAGE_REACTIONS`, `DIRECT_MESSAGES`, `DIRECT_MESSAGE_REACTIONS` and `MESSAGE_CONTENT`. Without the privileged `MESSAGE_CONTENT` the bot still reads DMs and messages that mention it, but a channel in `OWNERS` hears every message, so it needs it; turn it on in the Developer Portal or the Gateway closes with `4014`.

## Places

| Place              | What it is                                  | `chatId`            |
| ------------------ | ------------------------------------------- | ------------------- |
| DM                 | `guild_id` absent                           | the DM channel's id |
| Text channel       | `guild_id` present                          | the channel id      |
| Thread, forum post | a channel of its own; messages carry its id | the thread's id     |

A thread is its own chat, so `topic`, `thread` and `post` stay `null`. A DM's channel id is not the user's id: an owner is `discord:<user id>`, a channel that is its own relationship `discord:<channel id>`.

## Messages

- Taken: types `0` (default) and `19` (reply). Bots and webhook messages are dropped.
- Addressed: a DM, a message whose `mentions` hold the bot, or a reply to the bot (`referenced_message.author`). `quoted` is a reply's `message_reference.message_id`.
- `<@id>` reads as `@name` from `mentions`, custom emoji `<:name:id>` as `:name:`, `||…||` as `<spoiler>…</spoiler>`.
- Attachments by `content_type`: images are read by URL (signed; Discord expires them, so `look` runs on arrival); video, audio (voice when `IS_VOICE_MESSAGE`), other files and polls read as unreadable. Stickers: PNG and APNG from `cdn.discordapp.com/stickers/<id>.png`, GIF from `media.discordapp.net/stickers/<id>.gif`, Lottie unread.
- Reactions: `MESSAGE_REACTION_ADD`, not ours and not a bot's; a custom emoji reads as `:name:`. The event has no time, so it is stamped on arrival.

## Sending

- `POST /channels/{id}/messages` with `allowed_mentions: { parse: [] }`, so her words never ping anyone; a quote is `message_reference` with `fail_if_not_exists: false`.
- Pictures and stickers go as `files[0]` with `payload_json`.
- Typing is `POST /channels/{id}/typing`, a reaction `PUT …/reactions/{emoji}/@me`, unsend `DELETE …/messages/{id}`.
- Every REST call carries `Authorization: Bot <token>` and a `DiscordBot (…)` user agent.

## Not on Discord

Owner commands: Discord has no command menu without registering slash commands, which arrive as interactions; `/status` and the rest stay on Telegram, and a typed `/…` is an ordinary message. Join review and her channel posts are Telegram's.

## References

- [Gateway](https://discord.com/developers/docs/events/gateway): connecting, heartbeats, resuming, intents.
- [Gateway events](https://discord.com/developers/docs/events/gateway-events): Hello, Ready, `MESSAGE_CREATE`, `MESSAGE_REACTION_ADD`.
- [Opcodes and status codes](https://discord.com/developers/docs/topics/opcodes-and-status-codes): the close codes the loop sorts into stale and fatal.
- [Message](https://discord.com/developers/docs/resources/message): the message object, create, delete, reactions; typing is under [Channel](https://discord.com/developers/docs/resources/channel).
- [API reference](https://discord.com/developers/docs/reference): authentication, the user agent, file uploads.
