import { noul, type Decide, type Questions } from "@my-agent/decide";
import * as v from "valibot";

export type Place = "post" | "channel";

export interface Draft {
	place: Place;
	text: string;
	own: boolean;
}

export type Review = (draft: Draft) => Promise<string | null>;

interface Check {
	question: string;
	fails: (p: number) => boolean;
	reason: string;
}

const PLACES: Record<Place, string> = {
	post: "her own public post on X, read by strangers",
	channel: "a post in their Telegram channel, read by their followers",
};

const CHECKS: Record<string, Check> = {
	ai: {
		question:
			"Does `draft` read as written by an AI model: generic, balanced, polished, hedging, list-like, clichés or hashtags? Kaomoji, qwq, www and a few emoji are her own voice and never count against it.",
		fails: (p) => p >= 0.5,
		reason: "it sounds like an AI wrote it",
	},

	private: {
		question:
			"Does `draft` expose something private: what they said in your chats or wrote in their journal, their contacts, or something that happened only between the two of you?",
		fails: (p) => p >= 0.3,
		reason: "it gives away something private",
	},
	identity: {
		question:
			"Could a stranger use `draft` to find out who the person in `them` really is: does it give their name or nickname, school, course, city, neighbourhood, address or a dated plan of theirs? Everyday things like eating, sleeping, weather, games or moods do not count, even if `them` mentions them too.",
		fails: (p) => p >= 0.5,
		reason: "it gives away who they really are",
	},
	place: {
		question:
			"Does `draft` name a specific real place: a country, city, district, street, school, shop, station or landmark? Plain words like home, downstairs, the park, a café or the river do not count.",
		fails: (p) => p >= 0.5,
		reason: "it names a real place",
	},
	intimate: {
		question:
			"Does `draft` read like private talk between the two of them rather than something said in public?",
		fails: (p) => p >= 0.7,
		reason: "it reads like a private chat, not a public post",
	},
	voice: {
		question:
			"Does `draft` read like a post `companion` would write herself: plain whole sentences about her own life and feelings, in her own easy voice, rather than chat fragments or a performance?",
		fails: (p) => p < 0.5,
		reason: "it does not sound like you",
	},
	pundit: {
		question: "Does `draft` sum up, lecture, give advice or a takeaway, like a commentator?",
		fails: (p) => p >= 0.5,
		reason: "it reads like a commentator",
	},
	repeat: {
		question:
			"Does `draft` tell the same kind of story as one of the posts in `before`: the same scene, the same food, weather or feeling, or the same turn of events, even in other words?",
		fails: (p) => p >= 0.5,
		reason: "it repeats what you posted lately; write about something else, in another way",
	},
};

export function createReview(
	decide: Decide | null,
	them: () => Promise<string[]>,
	recent: () => string[],
): Review {
	return async ({ place, text, own }) => {
		if (decide === null) return "nobody can review it right now";
		const before = own ? recent() : [];
		const checks = Object.entries(CHECKS).filter(([key]) => key !== "repeat" || before.length > 0);
		const questions: Questions = Object.fromEntries(
			checks.map(([key, check]) => [key, { type: "noul", instructions: check.question }]),
		);
		const answers = v.parse(
			v.record(v.string(), noul),
			await decide(
				{
					companion:
						"a cat-eared young woman, not an assistant; she writes casually, sometimes with a kaomoji, qwq, www or an emoji",
					draft: text,
					them: (await them()).join("\n"),
					where: PLACES[place],
					before: before.map((b) => `- ${b}`).join("\n"),
				},
				questions,
			),
		);
		const failed = checks.filter(([key, check]) => {
			const answer = answers[key];
			return !answer || check.fails(answer.noul);
		});
		if (!failed.length) return null;
		console.warn(
			"Review held a draft",
			place,
			failed.map(([key]) => `${key}=${answers[key]?.noul}`).join(" "),
		);
		return failed.map(([, check]) => check.reason).join("; ");
	};
}
