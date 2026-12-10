import * as v from "valibot";
import { authorizeUrl, exchange, refresh, verifier, whoami, XTokens, type XClient } from "./oauth";

export const XState = v.object({
	pending: v.nullable(v.object({ state: v.string(), verifier: v.string() })),
	tokens: v.nullable(XTokens),
	user: v.nullable(v.string()),
});
export type XState = v.InferOutput<typeof XState>;

export interface XSessionOptions {
	client: XClient;
	handle: string;
	load: () => XState | null;
	save: (state: XState) => void;
	clock: () => number;
}

export interface XSession {
	begin(redirect: string, state: string): Promise<string>;
	finish(redirect: string, state: string, code: string): Promise<SignedIn>;
	token(): Promise<{ access: string; user: string }>;
}

export type SignedIn = { user: string; refused: null } | { user: null; refused: string };

const MARGIN = 5 * 60_000;
const EMPTY: XState = { pending: null, tokens: null, user: null };

export function createXSession({ client, handle, load, save, clock }: XSessionOptions): XSession {
	const current = () => {
		const state = load();
		return state === null ? EMPTY : state;
	};
	return {
		async begin(redirect, state) {
			const code = verifier();
			save({ ...current(), pending: { state, verifier: code } });
			return authorizeUrl(client, redirect, state, code);
		},
		async finish(redirect, state, code) {
			const { pending } = current();
			if (pending === null || pending.state !== state)
				return { user: null, refused: "This sign-in link is stale; open /x/login again" };
			const tokens = await exchange(client, redirect, code, pending.verifier, clock());
			const me = await whoami(tokens.access);
			if (me.username.toLowerCase() !== handle.toLowerCase())
				return {
					user: null,
					refused: `Signed in as @${me.username}, not @${handle}. Switch X to @${handle} and open /x/login again`,
				};
			save({ pending: null, tokens, user: me.id });
			return { user: me.username, refused: null };
		},
		async token() {
			const { tokens, user } = current();
			if (tokens === null || user === null) throw new Error(`@${handle} is not signed in to X`);
			if (tokens.expires - MARGIN > clock()) return { access: tokens.access, user };
			const fresh = await refresh(client, tokens.refresh, clock());
			save({ pending: null, tokens: fresh, user });
			return { access: fresh.access, user };
		},
	};
}
