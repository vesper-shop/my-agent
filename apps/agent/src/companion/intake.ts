import type { ChannelName, InboundMessage } from "@my-agent/channels";
import type { Conversation } from "@my-agent/conversation";
import type { Events } from "@my-agent/events";
import type { Persona } from "@my-agent/persona";
import * as v from "valibot";

export const Heard = v.object({
	text: v.string(),
	addressed: v.boolean(),
	at: v.nullable(v.object({ chat: v.string(), messageId: v.string() })),
});
export type Heard = v.InferOutput<typeof Heard>;

export interface IntakeOptions {
	conversation: Conversation;
	events: Events;
	persona: Persona;
	recent: () => string[];
	look: (name: ChannelName, ref: string) => Promise<string>;
	sticker: (name: ChannelName, ref: string, key: string) => Promise<string>;
	links: (text: string) => Promise<string[]>;
	delay: () => number;
	wake: (delay: number) => Promise<void>;
	tick: () => Promise<void>;
	mine: (origin: string) => boolean;
	weigh: (id: string, said: string) => Promise<void>;
	perceive: (id: string, heard: Heard) => Promise<void>;
}

export function createIntake(options: IntakeOptions) {
	const { conversation, events, persona } = options;
	return {
		async read(message: InboundMessage, look: boolean) {
			if (message.kind === "post" && message.origin !== null && options.mine(message.origin))
				return conversation.mark(message);
			const { attachment } = message.kind === "reaction" ? { attachment: null } : message;
			const seen =
				!look || attachment === null
					? null
					: attachment.kind === "image" || attachment.kind === "frame"
						? await options.look(message.channel, attachment.ref)
						: attachment.kind === "sticker" && attachment.ref !== null
							? await options.sticker(message.channel, attachment.ref, attachment.key)
							: null;
			const linked = look && message.kind !== "reaction" ? await options.links(message.text) : [];
			const event = conversation.receive(message, seen, linked);
			if (event === null) return;
			events.push(event);
			if (message.kind === "text" && message.direct) await options.weigh(event.id, event.text);
			await persona.observe({ kind: "user", text: event.text });
			await options.perceive(event.id, {
				text: event.text,
				addressed: message.kind === "reaction" || message.addressed,
				at:
					message.kind === "reaction" || event.chat === null
						? null
						: { chat: event.chat, messageId: message.messageId },
			});
			await options.tick();
		},
		async perceive({ text, addressed, at }: Heard) {
			const perceived = await persona.perceive({ text, recent: options.recent(), addressed });
			if (perceived === null || perceived.reply)
				await options.wake(perceived !== null && perceived.risk ? 0 : options.delay());
			if (perceived !== null && perceived.gesture && at)
				await conversation.reactTo(at.chat, at.messageId, perceived.gesture);
		},
		missed: () => options.wake(options.delay()),
	};
}
