# my-agent

An emotional companion, 柒夜 / Vesper, living on Cloudflare Workers. She talks over Telegram and Feishu, reads your forwarded mail, scrolls X and the AI news when she is curious, looks back at old diaries, and keeps each relationship in its own Durable Object.

![Every input becomes an event in one queue; a single turn reads them all](docs/design.svg)

- **One queue.** Messages, mail, picked posts and stories, memories, hunger, heartbeats and due tasks all become events. A turn hands every queued event to the model as one input.
- **The model senses, code moves.** Jev reads each message; the persona engine turns that into mood, drives, energy and relationship, then into the prompt, temperature and pacing.
- **She decides when to speak.** A heartbeat every 15 minutes opens a proactive gate only when she is awake, a drive is strong and she has not already said too much today.
- **One relationship, one transcript.** Direct chats, groups and channel comments share her memory and one model transcript. Each reply names the message it answers (`#n`), and the reply goes to the chat that message came from.
- **Owner commands.** `/status`, `/help` and `/x` (the X sign-in link) work only for your own Telegram account in `OWNERS`; they are answered directly and never reach the model.

## Compared with other chat agents

![Alma also has a changing mood and sleep, and surowan sleeps on a token budget, but only my-agent computes mood in code from each message, lets feelings steer the reply and reaches out from her own drives](docs/compare.svg)

## Develop

```bash
pnpm dev       # Void dev server with the local Workers runtime
pnpm check     # Codegen, format, lint, type check
pnpm test      # Unit tests
pnpm test:e2e  # Real dev server against mock channels, model and memory
pnpm deploy    # Build and deploy
```

## Docs

- [Architecture](docs/ARCHITECTURE.md)
- [Deployment](docs/DEPLOYMENT.md)
- [Persona](docs/PERSONA.md)
