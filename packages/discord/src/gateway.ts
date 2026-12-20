import type { $Fetch } from "ofetch";
import * as v from "valibot";
import { HOUR } from "@my-agent/core";
import type { InboundMessage } from "@my-agent/channels";
import { readMessage, readReaction } from "./read";

const GUILD_MESSAGES = 1 << 9;
const GUILD_MESSAGE_REACTIONS = 1 << 10;
const DIRECT_MESSAGES = 1 << 12;
const DIRECT_MESSAGE_REACTIONS = 1 << 13;
const MESSAGE_CONTENT = 1 << 15;
export const INTENTS =
	GUILD_MESSAGES |
	GUILD_MESSAGE_REACTIONS |
	DIRECT_MESSAGES |
	DIRECT_MESSAGE_REACTIONS |
	MESSAGE_CONTENT;

const DISPATCH = 0;
const HEARTBEAT = 1;
const IDENTIFY = 2;
const RESUME = 6;
const RECONNECT = 7;
const INVALID_SESSION = 9;
const HELLO = 10;
const HEARTBEAT_ACK = 11;

const RESTART = 4000;
const STALE = [4007, 4009];
const FATAL = [4004, 4010, 4011, 4012, 4013, 4014];

const Session = v.object({
	id: v.string(),
	url: v.string(),
	seq: v.nullable(v.number()),
	me: v.string(),
});

export const GatewayState = v.object({
	session: v.nullable(Session),
	held: v.nullable(v.number()),
});
export type GatewayState = v.InferOutput<typeof GatewayState>;

export interface GatewayStore {
	load(): GatewayState;
	save(state: GatewayState): void;
}

export interface Gateway {
	keep(): Promise<void>;
}

export interface GatewayOptions {
	token: string;
	api: $Fetch;
	store: GatewayStore;
	onMessage: (message: InboundMessage) => Promise<void>;
	clock: () => number;
	random: () => number;
}

const Payload = v.object({
	op: v.number(),
	d: v.nullish(v.unknown(), null),
	s: v.nullish(v.number(), null),
	t: v.nullish(v.string(), null),
});
const Hello = v.object({ heartbeat_interval: v.number() });
const Ready = v.object({
	session_id: v.string(),
	resume_gateway_url: v.string(),
	user: v.object({ id: v.string() }),
});
const Bot = v.object({ url: v.string() });

export function createGateway(options: GatewayOptions): Gateway {
	const { token, api, store, onMessage, clock, random } = options;
	let socket: WebSocket | null = null;

	async function keep() {
		if (socket) return;
		const { session, held } = store.load();
		if (held !== null && held > clock()) return;
		const url = session ? session.url : v.parse(Bot, await api("/gateway/bot")).url;
		if (socket) return;
		open(url, session);
	}

	function open(url: string, resumed: v.InferOutput<typeof Session> | null) {
		const ws = new WebSocket(`${url}/?v=10&encoding=json`);
		socket = ws;
		let session = resumed;
		let seq = resumed ? resumed.seq : null;
		let acked = true;
		let ready = false;
		let interval = 0;
		let beat: ReturnType<typeof setTimeout> | null = null;

		const send = (op: number, d: unknown) => ws.send(JSON.stringify({ op, d }));
		const heartbeat = () => send(HEARTBEAT, seq);
		const save = (next: typeof session) => {
			session = next;
			store.save({ session, held: null });
		};

		function drop() {
			if (beat !== null) clearTimeout(beat);
			if (socket === ws) socket = null;
		}

		function restart() {
			drop();
			keep().catch((error: unknown) => console.error("Discord gateway reconnect failed", error));
		}

		function pulse() {
			if (!acked) {
				ws.close(RESTART);
				restart();
				return;
			}
			acked = false;
			heartbeat();
			beat = setTimeout(pulse, interval);
		}

		async function receive(raw: string) {
			const { op, d, s, t } = v.parse(Payload, JSON.parse(raw));
			if (s !== null) seq = s;
			if (op === HELLO) {
				interval = v.parse(Hello, d).heartbeat_interval;
				beat = setTimeout(pulse, interval * random());
				if (session) send(RESUME, { token, session_id: session.id, seq });
				else
					send(IDENTIFY, {
						token,
						intents: INTENTS,
						properties: { os: "linux", browser: "my-agent", device: "my-agent" },
					});
			}
			if (op === HEARTBEAT_ACK) acked = true;
			if (op === HEARTBEAT) heartbeat();
			if (op === RECONNECT) ws.close(RESTART);
			if (op === INVALID_SESSION) {
				ready = false;
				if (d !== true) save(null);
				ws.close(RESTART);
			}
			if (op !== DISPATCH) return;
			if (t === "READY") {
				const ok = v.parse(Ready, d);
				ready = true;
				save({ id: ok.session_id, url: ok.resume_gateway_url, seq, me: ok.user.id });
				return;
			}
			if (t === "RESUMED") ready = true;
			if (!session) throw new Error(`Discord sent ${t} before READY`);
			save({ ...session, seq });
			const message =
				t === "MESSAGE_CREATE"
					? readMessage(d, session.me)
					: t === "MESSAGE_REACTION_ADD"
						? readReaction(d, session.me, clock())
						: null;
			if (message) await onMessage(message);
		}

		ws.addEventListener("message", (event) => {
			if (socket !== ws) return;
			receive(String(event.data)).catch((error: unknown) =>
				console.error("Discord gateway event failed", error),
			);
		});
		ws.addEventListener("close", (event) => {
			if (socket !== ws) return;
			drop();
			if (FATAL.includes(event.code)) {
				console.error("Discord gateway refused the bot", event.code);
				store.save({ session: null, held: clock() + HOUR });
				return;
			}
			if (STALE.includes(event.code)) save(null);
			if (ready) restart();
		});
	}

	return { keep };
}
