import { waitUntil } from "cloudflare:workers";
import { env } from "void/env";
import { COMMANDS, type InboundCommand, type InboundMessage } from "@my-agent/channels";
import { channel } from "#channels";
import { Companion } from "#durable/companion";

const HELP = Object.entries(COMMANDS)
	.map(([name, description]) => `/${name} — ${description}`)
	.join("\n");

async function answer(principal: string, command: InboundCommand, origin: string) {
	const companion = Companion.get(principal);
	const text =
		command.name === "help"
			? HELP
			: command.name === "status"
				? await companion.status()
				: await companion.xLogin(`${origin}/x/callback`).catch(() => "这个账号没有配置 X。");
	await channel(command.channel).send(command.address, text, null);
}

export async function deliver(
	message: InboundMessage | InboundCommand,
	origin: string,
): Promise<void> {
	const sender = `${message.channel}:${message.senderId}`;
	if (message.kind === "command") {
		const owner = env.OWNERS[sender];
		if (owner) waitUntil(answer(owner, message, origin));
		return;
	}
	const chat = message.kind === "reaction" ? null : `${message.channel}:${message.address.chatId}`;
	const addressed = message.kind === "reaction" || message.addressed;
	const principal = (chat && env.OWNERS[chat]) || (addressed && env.OWNERS[sender]);
	const delivered =
		message.kind !== "reaction" && env.OWNERS[sender] === principal
			? { ...message, from: null }
			: message;
	if (principal) waitUntil(Companion.get(principal).receive(delivered));
	else console.warn("Ignored message from a sender not in OWNERS", sender);
}
