import { choice, type Decide, type Questions } from "@my-agent/decide";
import type { Notice } from "@my-agent/events";
import { clip, DAY, untrusted, type Sql } from "@my-agent/core";
import * as v from "valibot";

export const Mail = v.object({
	id: v.nullish(v.string(), null),
	from: v.string(),
	subject: v.nullish(v.string(), null),
	text: v.nullish(v.string(), null),
	html: v.nullish(v.string(), null),
	headers: v.object({
		"list-unsubscribe": v.nullish(v.string(), null),
		precedence: v.nullish(v.string(), null),
	}),
	attachments: v.array(
		v.object({
			filename: v.nullish(v.string(), null),
			disposition: v.nullish(v.string(), null),
		}),
	),
	at: v.number(),
});
export type Mail = v.InferOutput<typeof Mail>;
export type Delivered = v.InferInput<typeof Mail>;
export type Markdown = (html: string) => Promise<string>;

const BODY = 1500;
const LONG_LINK = 60;
const KEEP_MS = 30 * DAY;
const TAG = /<\/?[a-z][^>]*>/i;
const LINK = /https?:\/\/([^/\s?#<>"')\]]+)[^\s<>"')\]]*/g;
const IMAGE = /!\[[^\]]*\]\([^)]*\)/g;
const REPLY = /^(On .{1,200} wrote:|在.{1,200}写道[:：])\s*$/m;

const KINDS = {
	study: "学业",
	work: "工作",
	parcel: "包裹",
	money: "账单",
	travel: "出行",
	appointment: "预约",
	official: "证件政务",
	service: "服务提醒",
	personal: "来信",
	action: "待处理",
};

const QUESTIONS: Questions = {
	kind: {
		type: "choice",
		instructions:
			"`companion` reads `user`'s mail for them and only brings up what needs a person. `mail.bulk` means it was sent to a mailing list. What kind of mail is `mail`?",
		criteria: {
			study: "Coursework, grades, exams, deadlines, supervisors or the university",
			work: "Interviews, offers, applications, recruiters, colleagues or clients",
			parcel: "A parcel shipped, out for delivery, delivered, held or waiting for pickup",
			money: "A bill, failed payment, renewal charge, refund or bank notice",
			travel: "A flight, train or hotel booking, a change, cancellation or check-in",
			appointment: "A booking, appointment, invitation or schedule change to confirm or attend",
			official: "Visa, immigration, tax, government, legal, insurance, landlord or rent",
			service:
				"A service needing action: expiring account, domain or certificate, quota, outage, failed job",
			personal: "A real person writing to them, or a reply they are waiting for",
			action: "Anything else asking them to reply, decide, pay, sign, book or show up",
			silent:
				"An echo of something they just did themselves (a verification code, sign-in link or alert, passkey or password change), ads, promotions, newsletters, social notifications, receipts, digests, nothing to do",
		},
	},
};
const Answers = v.object({
	kind: choice([
		"study",
		"work",
		"parcel",
		"money",
		"travel",
		"appointment",
		"official",
		"service",
		"personal",
		"action",
		"silent",
	]),
});

async function body(mail: Mail, markdown: Markdown) {
	const markup =
		mail.text !== null && !TAG.test(mail.text) ? null : mail.html === null ? mail.text : mail.html;
	const text =
		markup !== null
			? (await markdown(markup)).replace(IMAGE, "")
			: mail.text === null
				? ""
				: mail.text;
	const reply = text.search(REPLY);
	return clip(
		(reply < 0 ? text : text.slice(0, reply))
			.split("\n")
			.filter((line) => !line.trimStart().startsWith(">"))
			.join("\n")
			.replace(LINK, (link, host: string) => (link.length > LONG_LINK ? host : link))
			.replace(/[ \t]+/g, " ")
			.replace(/\n\s*\n+/g, "\n")
			.trim(),
		BODY,
	);
}

export function triageMail(decide: Decide | null, sql: Sql, markdown: Markdown) {
	sql.exec("CREATE TABLE IF NOT EXISTS mails (id TEXT PRIMARY KEY, at INTEGER NOT NULL)");
	return async (mail: Mail): Promise<Notice | null> => {
		if (decide === null) return null;
		if (mail.id !== null && sql.exec("SELECT 1 FROM mails WHERE id = ?", mail.id).toArray().length)
			return null;
		const text = await body(mail, markdown);
		const bulk =
			mail.headers["list-unsubscribe"] !== null ||
			(mail.headers.precedence !== null && /^(bulk|list|junk)$/i.test(mail.headers.precedence));
		const attachments = mail.attachments.flatMap((a) =>
			a.disposition === "attachment" && a.filename !== null ? [a.filename] : [],
		);
		const answers = v.parse(
			Answers,
			await decide(
				{ mail: { from: mail.from, subject: mail.subject, body: text, bulk, attachments } },
				QUESTIONS,
			),
		);
		if (mail.id !== null) {
			sql.exec("INSERT OR IGNORE INTO mails (id, at) VALUES (?, ?)", mail.id, mail.at);
			sql.exec("DELETE FROM mails WHERE at < ?", mail.at - KEEP_MS);
		}
		const kind = answers.kind.choice;
		if (kind === "silent") return null;
		return {
			id: `mail:${mail.at}`,
			text: `（收到一封${KINDS[kind]}邮件：\n${untrusted("mail", `来自 ${mail.from}${mail.subject === null ? "" : `\n主题：${mail.subject}`}${attachments.length ? `\n附件：${attachments.join("、")}` : ""}\n\n${text}`)}\n用一两句话把要点告诉ta，要ta做什么、什么时候；有截止或约好的时间，用 track 记下。）`,
			at: mail.at,
			quiet: false,
		};
	};
}
