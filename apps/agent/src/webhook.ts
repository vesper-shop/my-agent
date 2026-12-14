import type { ChannelName } from "@my-agent/channels";
import { adapter } from "#channels";
import { deliver } from "#ingress";

export function webhook(name: ChannelName) {
	let handle: ((request: Request) => Promise<Response>) | null = null;
	let origin = "";
	return async (request: Request): Promise<Response> => {
		const configured = adapter(name);
		if (!configured) return new Response("Not Found", { status: 404 });
		origin = new URL(request.url).origin;
		if (!handle) handle = configured.webhook((message) => deliver(message, origin));
		return handle(request);
	};
}
