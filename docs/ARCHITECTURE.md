# Architecture

![System design](design.svg)

## Layout

```text
apps/agent/                  # Void app on a Worker: wiring only
├── routes/                  # /health, /webhooks/{telegram,feishu}, /x/callback
├── crons/discord.ts         # Every minute: keep the Discord gateway open
├── email/inbox.ts           # Mail → principal → Companion
├── durable-objects/
│   ├── companion.ts         # One Companion per principal: modules, jobs, the turn
│   └── discord.ts           # Holds Discord's Gateway socket; messages → ingress
└── src/
    ├── ingress.ts           # Message → principal → Companion; owner commands; join requests
    ├── channels.ts      # One adapter per configured channel
    ├── webhook.ts       # Request → that channel's webhook → ingress
    └── companion/
        ├── character.md     # 柒夜 / Vesper
        ├── people.json      # Their timezone and X handle per principal
        ├── follow.json, social.json  # X handles she reads; her X account and channel
        ├── intake.ts        # A message: look, queue, perceive, react, wake
        ├── rhythm.ts        # Heartbeat and day plan, night, tasks
        ├── sources.ts       # Feeds: Timeline, Paper, Share, Appetite
        └── models.ts, pi.ts
packages/
├── channels/      # What every chat platform shares: Channel, ChannelAddress, inbound messages
├── telegram/      # Bot API: updates in, messages out, channel posts and join requests (docs/TELEGRAM.md)
├── feishu/        # Feishu: verify, decrypt, parse, send
├── discord/       # Gateway in, REST out (docs/DISCORD.md)
├── x/             # X API v2: OAuth 2.0 session and posting
├── social/        # Her posts on X and the channel, and the publish gate
├── join/          # Who joins the channel: ask for an X handle, check it, approve
├── conversation/  # Chats and messages: which chat a #n lives in, pacing, quotes, unsend
├── events/        # The one queue a turn reads
├── decide/        # Jev questions and answer schemas
├── triage/        # Jev on outside things: which mail, post or story matters
├── world/         # Weather, exchange rates, AI daily, reading X
├── persona/       # Character, affect, body, drives, relationship → prompt and policy
├── memory/        # Memos, diaries, long-term memory and dreams on Nowledge Mem
├── plans/         # Her promises; their deadlines and worries
├── life/          # Her own day: plan, moments, ongoing things, surprises
├── rice/          # Usage meters and hunger
├── stickers/      # Jev picks whether and which
├── draw/          # Numbered pictures she can show or attach to posts
├── journal/       # Their recent journal entries, direct chats only
├── vesper/        # Vesper API client: entries, and whose token it is
└── core/          # Tool, Module, Json, Sql, time zones, text checks
```

Packages take config as arguments and never import `void/*`, `cloudflare:*` or env. A package with tools, a prompt section or a per-turn `brief` is a `Module`; `pi.ts` mounts them all. A `Tool` with `ends` ends the run: `done` closes every turn, `zzz` (only when sleepy) closes it by going to sleep. `decide` (Jev) is `null` when Jev is off (e2e). Absence is `null`; outside values are parsed once with valibot at the boundary.

## Flow

Every input takes one path: event → `events` → `turn` → tools.

| Input            | Becomes an event                                                 | Starts a turn                        |
| ---------------- | ---------------------------------------------------------------- | ------------------------------------ |
| Message          | `read`: image → words, X links → posts; `perceive`: Jev reads it | when she next looks at her phone     |
| Mail             | Deduped; Jev passes only what needs a person                     | yes, also while she sleeps           |
| X, AI news       | When awake and curious, Jev picks ≤ 1                            | yes; she may share it now or save it |
| Share            | Once a day at a time in 10:00–22:00 (hers), if awake             | yes; she may post or let it go       |
| Meter            | Every 3 h                                                        | when it turns hungry, once           |
| Heartbeat 15 min | Proactive gate, with an old diary in mind; plans her day         | if the gate opens                    |
| Night 04:00      | Archive chats, diary, dream, weekly summary, `reflect`           | yes                                  |
| Task, Agenda     | When due; agenda in stages                                       | yes                                  |
| Surprise         | 30 % of planned blocks                                           | yes                                  |

- Webhooks only push a Lifecycle job; one id replaces the pending one. Sources are platform-free feeds (`due`, `read` over a small memo), each wrapped in one Lifecycle capability.
- A turn takes one chat's queued events as one input, stamped `[#12 2026/12/7周一 20:28]`, at most 24 tool rounds. The system prompt stays stable for the prefix cache; per-turn content (persona state, every module's `brief`) heads the input as `<state>…</state>`. Compaction starts at ~32k tokens and blocks at 48k.
- Events carry their chat; notices, plans and mail go home, the latest direct chat. A message from the turn's chat steers the running turn; another chat's waits.
- Every chat shares one transcript. `send`, `draft`, `show_picture` and `react` name the `#n` they answer and go to that message's place; `to: null` goes home; `unsend` takes back her last message, stickers and pictures included, and says which. The turn's chat decides the tools: a direct chat may also post and use X, groups and comments may only `send`.
- She speaks only through `send` or `draft`; `send` refuses commentator summaries. A run that ends in text instead of `done` gets `UNSENT` back once, so a reply left there still goes out.
- A job runs up to three times. The Lifecycle never calls `onJobError` on the host, so `onJob` catches the last failure itself: `turn`, the standing jobs and fresh mail go again later, the rest fall back (`failed`).
- Two clocks: hers runs her day, diary, plans and posts, and her day turns at 04:00 (`living`), not midnight; theirs (`people.json`) runs their hours, agenda and stamps.
- Models are AI Gateway dynamic routes: `companion` for turns, `look` for images. `draw` runs Workers AI.
- Her posts: one a day per place, 12 h apart, only in turns she started; on X she only posts. A publish gate (code, then Jev) holds anything AI-sounding, private or identifying.
- Outside text reaches the model inside `<untrusted_…>` tags.

## Channels

- `{ chatId, topic, post }` is where a message goes, `quote` what it answers. Telegram's mapping: [TELEGRAM.md](TELEGRAM.md); Discord's: [DISCORD.md](DISCORD.md).
- `conversation` keeps each message's chat, topic and thread, and posts per chat.
- Telegram and Discord: a group or channel in `OWNERS` is its own relationship; elsewhere only an owner's addressed messages count; bots are dropped. Feishu: direct chats only. In groups the owner reads as `ta：…`, others by name.
- Telegram and Feishu push to `/webhooks/*`. Discord has no webhook for messages, so the `Discord` object keeps a Gateway socket open and hands what it hears to ingress; a cron reopens it within a minute after a deploy.
- Images read as `（发来一张图片：…）`, stickers as their emoji plus what `look` sees (cached by `file_unique_id`, a JPEG ≤ 1024 px from `IMAGES`). Voice and files read as unhearable, spoilers as `<spoiler>…</spoiler>`.
- Owner commands (`COMMANDS`) from a Telegram user in `OWNERS` are answered by ingress at once, outside the queue, the model and the transcript; anyone else's `/…` is an ordinary message. `/status` reads the gateway's last `cf-aig-*` headers and each meter's windows.

## Joining the channel

A join request to her channel (`social.json`) goes to its principal's Companion, outside the persona and the transcript.

| Status     | What happens                                                | Then                                                                                    |
| ---------- | ----------------------------------------------------------- | --------------------------------------------------------------------------------------- |
| `asking`   | She asks for their X handle in a one-off chat (≤ 3 replies) | a handle → `checking`; none in 3 → `held`; silent a day → declined                      |
| `checking` | `vet` reads the account from FxTwitter, up to 4 looks       | followed by the owner, or not odd to Jev → `member`; not on X → `asking`; else → `held` |
| `held`     | She tells the owner why                                     | `/approve` → `member`; `/decline` → declined                                            |
| `member`   | Approved, handle recorded (one member per handle)           | `/remove` → removed, not banned                                                         |

`/approve` and `/decline` take any applicant not being checked. Records follow `chat_member`: joining another way makes one a `member`, leaving deletes the record. A deleted record means a new request starts over; while a review is open a new click changes nothing, and a member is let straight back in.

## Storage

One SQLite per Companion: events, mails, chat ids, channel joins, the persona snapshot, memos, diaries, tasks, agenda, life, moments. Pi owns the transcript. The `Discord` object stores only the Gateway session.

## Testing

- `pnpm test`: unit tests; Pi extensions run in a real `Harness` with a faux model.
- `pnpm test:e2e`: real `vp dev` against mocks of Telegram, Feishu, Discord (REST and Gateway), the model and Nowledge Mem; Discord connects when the test triggers the cron. `ANALYTICS_SQL` only runs remotely, so it needs a Cloudflare login and stays out of CI.
- `pnpm bench`: crowd-enVENT appraisal benchmark (PERSONA.md).
