# Architecture

![System design](design.svg)

## Layout

```text
apps/agent/                  # Void app on a Worker: wiring only
├── routes/                  # /health, /webhooks/{telegram,feishu}, /x/{login,callback}, /api/presence
├── email/inbox.ts           # Mail → principal → Companion
├── durable-objects/
│   └── companion.ts         # One Companion per principal: modules, jobs, the turn
└── src/
    ├── ingress.ts           # Message → principal → Companion; owner commands
    ├── channels.ts      # One adapter per configured channel
    ├── webhook.ts       # Request → that channel's webhook → ingress
    └── companion/
        ├── character.md     # 柒夜 / Vesper
        ├── people.json      # Their timezone per principal
        ├── follow.json, social.json  # X handles she reads; her X account and channel
        ├── intake.ts        # A message: look, queue, perceive, react, wake
        ├── rhythm.ts        # Heartbeat and day plan, night, tasks
        ├── sources.ts       # Feeds: Timeline, Paper, Share, Reminisce, Appetite
        └── models.ts, pi.ts
packages/
├── channels/      # Protocols only: Telegram, Feishu, X API v2
├── social/        # Her posts on X and the channel, and the publish gate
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

Packages take config as arguments and never import `void/*`, `cloudflare:*` or env. A package with tools, a prompt section, a per-turn `brief` or an outward `presence` is a `Module`; `pi.ts` mounts them all. A `Tool` with `ends` (`zzz`) ends the run. `decide` (Jev) is `null` when Jev is off (e2e). Absence is `null`; outside values are parsed once with valibot at the boundary.

## Flow

Every input takes one path: event → `events` → `turn` → tools.

| Input            | Becomes an event                                                 | Starts a turn                        |
| ---------------- | ---------------------------------------------------------------- | ------------------------------------ |
| Message          | `read`: image → words, X links → posts; `perceive`: Jev reads it | when she next looks at her phone     |
| Mail             | Deduped; Jev passes only what needs a person                     | if she is awake                      |
| X, AI news       | When awake and curious, Jev picks ≤ 1                            | yes; she may share it now or save it |
| Share            | Once a day at a time in 10:00–22:00 (hers), if awake             | yes; she may post or let it go       |
| Reminisce        | Once a day: a diary from 1 year, 30 or 7 days ago                | no; brought up when it fits          |
| Meter            | Every 3 h                                                        | when it turns hungry, once           |
| Heartbeat 15 min | Proactive gate; plans her day                                    | if the gate opens                    |
| Night 04:00      | Archive chats, diary, dream, weekly summary, `reflect`           | yes                                  |
| Task, Agenda     | When due; agenda in stages                                       | yes                                  |
| Surprise         | 30 % of planned blocks                                           | yes                                  |

- Webhooks only push a Lifecycle job; one id replaces the pending one.
- Sources are platform-free feeds (`due`, `read` over a small memo); the Durable Object wraps each in one Lifecycle capability that keeps its keys and `read` job.
- A turn takes the queued events of one chat as one input, stamped `[#12 2026/12/7周一 20:28]`. At most 24 tool rounds.
- The system prompt stays stable for the prefix cache; per-turn content (persona state, every module's `brief`) heads the input as `<state>…</state>`. Compaction starts at ~32k tokens and blocks at 48k.
- Events carry their chat; notices, plans and mail belong to home, the latest direct chat. A message from the turn's chat steers the running turn; another chat's waits.
- Every chat shares one transcript, so where she speaks follows what she answers, not which chat the turn began in. `send`, `draft`, `show_picture` and `react` name the `#n` they answer; the reply goes to that message's chat, as a reply to it in groups and comments, and as a quote in a direct chat only when newer messages came after it. `to: null` is her speaking up on her own and goes home. A plain-text answer is sent to the newest message the run took in. `unsend` takes back her last message wherever it went.
- The turn's chat still decides which tools a place allows.
- Places are kept apart: a direct chat may `send`, post and use X; a group or a channel post's comments may only `send`.
- Two clocks: hers runs her day, diary, plans and posts; theirs (`people.json`) runs their usual hours, agenda and stamps.
- Models are AI Gateway dynamic routes: `companion` for turns, `look` to turn images into words; turns, eyes and meters share one gateway descriptor. `draw` runs Workers AI directly.
- She speaks only through `send` (or `draft`); `send` refuses commentator summaries in code.
- Her own posts: one a day per place, 12 h apart, only in turns she started. On X she only posts. A publish gate (code checks, then Jev) holds anything AI-sounding, private or identifying.
- Outside text reaches the model inside `<untrusted_…>` tags.

## Channels

- Telegram groups: a group in `OWNERS` is its own relationship; elsewhere only an `OWNERS` sender's addressed messages count. Bots are dropped. Feishu: direct chats only.
- In groups the owner's own messages read as `ta：…`, everyone else's with their names.
- Images read as `（发来一张图片：…）`, stickers as their emoji plus what `look` sees (cached by `file_unique_id`); `look` gets a JPEG ≤ 1024 px from `IMAGES`. Voice and files read as unhearable, spoilers as `<spoiler>…</spoiler>`.
- Owner commands: `/status` and `/help` from a Telegram user in `OWNERS` become an `InboundCommand`; ingress answers it at once (`Companion.status()`), outside the queue, the model and the transcript. Anyone else's `/…` is an ordinary message. The command menu is registered for those users' chats only.

## Presence API

Routes under `/api` share `routes/api/_middleware.ts`: it takes a Bearer token, asks Vesper (`VESPER_API_BASE`) whose it is, and lets it through only when that holder is the `owner` of a workspace that `OWNERS` maps as `vesper:<workspace id>`; the principal goes on to the route as `c.get("principal")`. Anything else is 401. Clients sign in at Vesper with OAuth 2.1 (PKCE) or use a personal token.

`GET /api/presence` returns her outward state as JSON for clients that show her, such as a desktop pet. The persona gives `name`, `alertness`, `tiredness`, `sleepUntil`, `mood` (PAD plus its octant word and strength), `emotions` (kind and intensity, strongest first, no causes), `stress`, `drives`, `relationship` (stage, intimacy, trust), `tendency` and `mode`; each module with a `presence` adds its own key (`life.doing`: the block she is in, or `null`); the Companion adds `replying`. Words, memory, mail, plans and traits stay private. Clients poll; there is no push.

## Storage

One SQLite per Companion: events, mails, chat ids, the persona snapshot, memos, diaries, tasks, agenda, life, moments. Pi owns the transcript.

## Testing

- `pnpm test`: unit tests; Pi extensions run in a real `Harness` with a faux model.
- `pnpm test:e2e`: real `vp dev` against mocks of Telegram, Feishu, the model and Nowledge Mem. `ANALYTICS_SQL` only runs remotely, so it needs a Cloudflare login and stays out of CI.
- `pnpm bench`: crowd-enVENT appraisal benchmark (PERSONA.md).
