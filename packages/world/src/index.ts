import type { Gateway, Module } from "@my-agent/core";
import { aiNews } from "./aihot";
import { exchange } from "./exchange";
import { search } from "./search";
import { weather } from "./weather";
import { following, type Following } from "./x";

export { daily, type Story } from "./aihot";
export { outlook } from "./weather";
export {
	createX,
	retell,
	sample,
	statusLinks,
	type Account,
	type Post,
	type Status,
	type X,
} from "./x";

export interface WorldOptions extends Following {
	gateway: Gateway | null;
}

export function createWorld({ gateway, ...options }: WorldOptions): Module {
	return {
		name: "world",
		tools: [
			weather,
			exchange,
			aiNews,
			...(gateway === null ? [] : [search(gateway)]),
			...(options.handles.length ? [following(options)] : []),
		],
		prompt: () =>
			"## 查到的东西\n查来的数字和资料，像普通人那样说个大概：「860 出头」「明天要下雨，记得带伞」，不报小数点、不念整段。超出你兴趣和专业的事，直说不太懂，查了再说，查到的也只挑ta用得上的讲。",
		brief: null,
	};
}
