import { ofetch } from "ofetch";
import * as v from "valibot";

export interface XClient {
	id: string;
	secret: string;
}

export const XTokens = v.object({
	access: v.string(),
	refresh: v.string(),
	expires: v.number(),
});
export type XTokens = v.InferOutput<typeof XTokens>;

const AUTHORIZE = "https://x.com/i/oauth2/authorize";
const TOKEN = "https://api.x.com/2/oauth2/token";
const ME = "https://api.x.com/2/users/me";
const SCOPES = "tweet.read tweet.write users.read media.write offline.access";

const Granted = v.object({
	access_token: v.string(),
	refresh_token: v.string(),
	expires_in: v.number(),
});
const Me = v.object({ data: v.object({ id: v.string(), username: v.string() }) });

const api = ofetch.create({ timeout: 10_000 });

const base64url = (bytes: Uint8Array) =>
	btoa(String.fromCharCode(...bytes))
		.replaceAll("+", "-")
		.replaceAll("/", "_")
		.replace(/=+$/, "");

export const verifier = () => base64url(crypto.getRandomValues(new Uint8Array(48)));

export async function authorizeUrl(client: XClient, redirect: string, state: string, code: string) {
	const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(code));
	const query = new URLSearchParams({
		response_type: "code",
		client_id: client.id,
		redirect_uri: redirect,
		scope: SCOPES,
		state,
		code_challenge: base64url(new Uint8Array(digest)),
		code_challenge_method: "S256",
	});
	return `${AUTHORIZE}?${query.toString()}`;
}

async function grant(client: XClient, form: Record<string, string>, now: number): Promise<XTokens> {
	const granted = v.parse(
		Granted,
		await api(TOKEN, {
			method: "POST",
			headers: {
				Authorization: `Basic ${btoa(`${client.id}:${client.secret}`)}`,
				"Content-Type": "application/x-www-form-urlencoded",
			},
			body: new URLSearchParams(form).toString(),
		}),
	);
	return {
		access: granted.access_token,
		refresh: granted.refresh_token,
		expires: now + granted.expires_in * 1000,
	};
}

export const exchange = (
	client: XClient,
	redirect: string,
	code: string,
	verified: string,
	now: number,
) =>
	grant(
		client,
		{ grant_type: "authorization_code", code, redirect_uri: redirect, code_verifier: verified },
		now,
	);

export const refresh = (client: XClient, token: string, now: number) =>
	grant(client, { grant_type: "refresh_token", refresh_token: token }, now);

export async function whoami(access: string) {
	return v.parse(Me, await api(ME, { headers: { Authorization: `Bearer ${access}` } })).data;
}
