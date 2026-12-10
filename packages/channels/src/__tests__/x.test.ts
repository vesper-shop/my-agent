import { afterEach, describe, expect, it, vi } from "vite-plus/test";
import { createXApi } from "../x/api";
import { createXSession, type XSession, type XState } from "../x/session";

afterEach(() => vi.unstubAllGlobals());

const REDIRECT = "https://agent.example/x/callback";
const NOW = 1_700_000_000_000;

function stub(answers: Record<string, () => Response>) {
	const requests: Request[] = [];
	vi.stubGlobal("fetch", async (input: string | URL | Request, init?: RequestInit) => {
		const request = new Request(input, init);
		requests.push(request);
		const url = new URL(request.url);
		const answer = answers[`${request.method} ${url.origin}${url.pathname}`];
		if (!answer) throw new Error(`Unexpected ${request.method} ${request.url}`);
		return answer();
	});
	return requests;
}

const granted = (access: string, refresh: string) => () =>
	Response.json({ access_token: access, refresh_token: refresh, expires_in: 7200 });
const me = (username: string) => () => Response.json({ data: { id: "42", username } });

function session(stored: XState | null) {
	let state = stored;
	const created = createXSession({
		client: { id: "client", secret: "secret" },
		handle: "milkybyte",
		load: () => state,
		save: (next) => {
			state = next;
		},
		clock: () => NOW,
	});
	return { session: created, state: () => state };
}

const signedIn = (expires: number): XState => ({
	pending: null,
	tokens: { access: "a1", refresh: "r1", expires },
	user: "42",
});

describe("x session", () => {
	it("signs in with PKCE and checks the account", async () => {
		const { session: s, state } = session(null);
		const url = new URL(await s.begin(REDIRECT, "me.1"));
		expect(url.origin + url.pathname).toBe("https://x.com/i/oauth2/authorize");
		expect(url.searchParams.get("code_challenge_method")).toBe("S256");
		expect(url.searchParams.get("scope")).toContain("offline.access");
		const requests = stub({
			"POST https://api.x.com/2/oauth2/token": granted("a1", "r1"),
			"GET https://api.x.com/2/users/me": me("MilkyByte"),
		});
		expect(await s.finish(REDIRECT, "me.1", "code")).toEqual({ user: "MilkyByte", refused: null });
		const body = new URLSearchParams(await requests[0]?.text());
		expect(body.get("grant_type")).toBe("authorization_code");
		expect(body.get("code_verifier")).toMatch(/^[\w-]{64}$/);
		expect(requests[0]?.headers.get("authorization")).toBe(`Basic ${btoa("client:secret")}`);
		expect(state()).toEqual({
			pending: null,
			tokens: { access: "a1", refresh: "r1", expires: NOW + 7_200_000 },
			user: "42",
		});
	});

	it("refuses another account and an unknown state", async () => {
		const { session: s, state } = session(null);
		await s.begin(REDIRECT, "me.1");
		expect((await s.finish(REDIRECT, "me.2", "code")).refused).toContain("stale");
		stub({
			"POST https://api.x.com/2/oauth2/token": granted("a1", "r1"),
			"GET https://api.x.com/2/users/me": me("someone"),
		});
		expect((await s.finish(REDIRECT, "me.1", "code")).refused).toContain(
			"Signed in as @someone, not @milkybyte",
		);
		expect(state()?.tokens).toBeNull();
	});

	it("refreshes near expiry and keeps the new refresh token", async () => {
		const fresh = session(signedIn(NOW + 3_600_000));
		expect(await fresh.session.token()).toEqual({ access: "a1", user: "42" });
		const stale = session(signedIn(NOW + 60_000));
		const requests = stub({ "POST https://api.x.com/2/oauth2/token": granted("a2", "r2") });
		expect(await stale.session.token()).toEqual({ access: "a2", user: "42" });
		expect(new URLSearchParams(await requests[0]?.text()).get("refresh_token")).toBe("r1");
		expect(stale.state()?.tokens?.refresh).toBe("r2");
	});
});

const fixed: XSession = {
	begin: async () => "",
	finish: async () => ({ user: "milkybyte", refused: null }),
	token: async () => ({ access: "a1", user: "42" }),
};

describe("x api", () => {
	it("posts as bearer", async () => {
		const requests = stub({
			"POST https://api.x.com/2/tweets": () =>
				Response.json({ data: { id: "99" } }, { status: 201 }),
		});
		expect(await createXApi(fixed).post({ text: "嗯", image: null })).toEqual({
			id: "99",
			refused: null,
		});
		expect(requests[0]?.headers.get("authorization")).toBe("Bearer a1");
		expect(await requests[0]?.json()).toEqual({ text: "嗯" });
	});

	it("uploads the picture, then posts with it", async () => {
		const requests = stub({
			"POST https://api.x.com/2/media/upload": () => Response.json({ data: { id: "m1" } }),
			"POST https://api.x.com/2/tweets": () =>
				Response.json({ data: { id: "99" } }, { status: 201 }),
		});
		const image = new Blob(["jpeg"], { type: "image/jpeg" });
		expect(await createXApi(fixed).post({ text: "今天的面", image })).toEqual({
			id: "99",
			refused: null,
		});
		const form = await requests[0]?.formData();
		expect(form?.get("media_category")).toBe("tweet_image");
		expect(await requests[1]?.json()).toEqual({ text: "今天的面", media: { media_ids: ["m1"] } });
	});

	it("does not post when the upload is refused", async () => {
		const requests = stub({
			"POST https://api.x.com/2/media/upload": () =>
				Response.json({ title: "Forbidden" }, { status: 403 }),
		});
		const image = new Blob(["jpeg"]);
		expect(await createXApi(fixed).post({ text: "嗯", image })).toEqual({
			id: null,
			refused: "Forbidden",
		});
		expect(requests).toHaveLength(1);
	});

	it("says why X refused, throws when broken", async () => {
		stub({
			"POST https://api.x.com/2/tweets": () =>
				Response.json({ detail: "Your account is suspended." }, { status: 403 }),
			"POST https://api.x.com/2/media/upload": () =>
				Response.json({ title: "Unauthorized" }, { status: 401 }),
		});
		expect(await createXApi(fixed).post({ text: "嗯", image: null })).toEqual({
			id: null,
			refused: "Your account is suspended.",
		});
		await expect(createXApi(fixed).post({ text: "嗯", image: new Blob(["jpeg"]) })).rejects.toThrow(
			"answered 401",
		);
	});
});
