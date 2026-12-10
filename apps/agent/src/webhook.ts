import { defineHandler } from "void";
import type { ChannelName } from "@my-agent/channels";
import { adapter } from "#channels";
import { deliver } from "#ingress";

export function webhook(name: ChannelName) {
	let handle: ((request: Request) => Promise<Response>) | null = null;
	return defineHandler((c) => {
		const configured = adapter(name);
		if (!configured) return c.notFound();
		if (!handle) handle = configured.webhook(deliver);
		return handle(c.req.raw);
	});
}
