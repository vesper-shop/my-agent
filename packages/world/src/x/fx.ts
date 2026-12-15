import { ofetch } from "ofetch";

export const profiles = (retry: number) =>
	ofetch.create({
		baseURL: "https://api.fxtwitter.com/2/profile",
		timeout: 10_000,
		headers: { "User-Agent": "CompanionBot/1.0" },
		retry,
		retryDelay: 1000,
		retryStatusCodes: [404, 429, 500, 502, 503, 504],
	});
