import { ofetch } from "ofetch";
import * as v from "valibot";

export interface Gateway {
	url: (provider: string) => Promise<string>;
	token: string;
}

export type Get = (provider: string, path: string) => Promise<object | null>;

const SHUT = [402, 403];
const Body = v.nullish(v.looseObject({}), null);

export function createGet(gateway: Gateway): Get {
	const api = ofetch.create({ headers: { "cf-aig-authorization": `Bearer ${gateway.token}` } });
	return async (provider, path) => {
		const response = await api.raw(`${await gateway.url(provider)}/${path}`, {
			ignoreResponseError: true,
		});
		if (SHUT.includes(response.status)) return null;
		if (!response.ok) throw new Error(`${provider}/${path} answered ${response.status}`);
		return v.parse(Body, response._data);
	};
}
