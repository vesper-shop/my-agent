import { defineEmail, parseEmail } from "void/email";
import { env } from "void/env";
import { Companion } from "#durable/companion";

export default defineEmail(async (message) => {
	const principal = env.OWNERS[`email:${message.to}`];
	if (!principal) {
		console.warn("Ignored mail to an address not in OWNERS", message.to);
		return;
	}
	const parsed = await parseEmail(message);
	await Companion.get(principal).mail({
		id: parsed.messageId,
		from: parsed.from ? `${parsed.from.name} <${parsed.from.address}>` : message.from,
		subject: parsed.subject,
		text: parsed.text,
		html: parsed.html,
		headers: Object.fromEntries(parsed.headers.map((h) => [h.key, h.value])),
		attachments: parsed.attachments.map(({ filename, disposition }) => ({ filename, disposition })),
		at: Date.now(),
	});
});
