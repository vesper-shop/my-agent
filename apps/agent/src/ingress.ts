import { waitUntil } from "cloudflare:workers";
import { env } from "void/env";
import {
	COMMANDS,
	type Command,
	type Inbound,
	type InboundCommand,
	type InboundJoin,
	type InboundMember,
	type InboundMessage,
} from "@my-agent/channels";
import { channel } from "#channels";
import socialConfig from "#companion/social.json";
import { Companion } from "#durable/companion";

const DOORS = Object.entries(socialConfig.channel);

const HELP = Object.entries(COMMANDS)
	.map(([name, description]) => `/${name} — ${description}`)
	.join("\n");

const ANSWERS: {
	[name in Command]: (
		companion: ReturnType<typeof Companion.get>,
		command: InboundCommand,
		origin: string,
	) => Promise<string>;
} = {
	status: (companion) => companion.status(),
	help: async () => HELP,
	x: (companion, _command, origin) => companion.xLogin(`${origin}/x/callback`),
	members: (companion, command) => companion.members(command.args),
	approve: (companion, command) => companion.approve(command.args),
	decline: (companion, command) => companion.decline(command.args),
	remove: (companion, command) => companion.remove(command.args),
};

async function answer(principal: string, command: InboundCommand, origin: string) {
	const text = await ANSWERS[command.name](Companion.get(principal), command, origin);
	const to = { chatId: command.chatId, topic: command.topic, post: null };
	await channel(command.channel).send(to, text, command.quote);
}

export async function deliver(message: Inbound, origin: string): Promise<void> {
	if (message.kind !== "command") return receive(message);
	const owner = env.OWNERS[`${message.channel}:${message.senderId}`];
	if (owner) waitUntil(answer(owner, message, origin));
}

export async function receive(
	message: InboundMessage | InboundJoin | InboundMember,
): Promise<void> {
	const sender = `${message.channel}:${message.senderId}`;
	if (message.kind === "join" || message.kind === "member") {
		const door = DOORS.find(([, chat]) => chat === message.chatId);
		if (door) waitUntil(Companion.get(door[0]).admit(message));
		else if (message.kind === "join")
			console.warn("Ignored a join request to a chat with no door", message.chatId);
		return;
	}
	const chat = message.kind === "reaction" ? null : `${message.channel}:${message.chatId}`;
	const addressed = message.kind === "reaction" || message.addressed;
	const principal = (chat && env.OWNERS[chat]) || (addressed && env.OWNERS[sender]);
	const delivered =
		message.kind !== "reaction" && env.OWNERS[sender] === principal
			? { ...message, from: null }
			: message;
	if (principal) waitUntil(Companion.get(principal).receive(delivered));
	else if (message.kind === "text" && message.direct && message.channel === "telegram")
		for (const [principal] of DOORS) waitUntil(Companion.get(principal).knock(message));
	else console.warn("Ignored message from a sender not in OWNERS", sender);
}
