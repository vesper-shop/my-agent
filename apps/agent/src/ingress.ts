import { waitUntil } from "cloudflare:workers";
import { env } from "void/env";
import {
	COMMANDS,
	type Command,
	type InboundCommand,
	type InboundJoin,
	type InboundMessage,
} from "@my-agent/channels";
import { channel } from "#channels";
import socialConfig from "#companion/social.json";
import { Companion } from "#durable/companion";

const DOORS = Object.entries(socialConfig.channel);

const HELP = Object.entries(COMMANDS)
	.map(([name, description]) => `/${name} — ${description}`)
	.join("\n");

const NO_DOOR = "这个账号没有要审核的频道。";

const ANSWERS: {
	[name in Command]: (
		companion: ReturnType<typeof Companion.get>,
		command: InboundCommand,
		origin: string,
	) => Promise<string>;
} = {
	status: (companion) => companion.status(),
	help: async () => HELP,
	x: (companion, _command, origin) =>
		companion.xLogin(`${origin}/x/callback`).catch(() => "这个账号没有配置 X。"),
	members: (companion, command) => companion.members(command.args).catch(() => NO_DOOR),
	reset: (companion, command) => companion.reset(command.args).catch(() => NO_DOOR),
};

async function answer(principal: string, command: InboundCommand, origin: string) {
	const text = await ANSWERS[command.name](Companion.get(principal), command, origin);
	await channel(command.channel).send(command.address, text, null);
}

export async function deliver(
	message: InboundMessage | InboundCommand | InboundJoin,
	origin: string,
): Promise<void> {
	const sender = `${message.channel}:${message.senderId}`;
	if (message.kind === "command") {
		const owner = env.OWNERS[sender];
		if (owner) waitUntil(answer(owner, message, origin));
		return;
	}
	if (message.kind === "join") {
		const door = DOORS.find(([, chat]) => chat === message.chatId);
		if (door) waitUntil(Companion.get(door[0]).admit(message));
		else console.warn("Ignored a join request to a chat with no door", message.chatId);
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
	else if (message.kind === "text" && message.direct && message.channel === "telegram")
		for (const [principal] of DOORS) waitUntil(Companion.get(principal).knock(message));
	else console.warn("Ignored message from a sender not in OWNERS", sender);
}
