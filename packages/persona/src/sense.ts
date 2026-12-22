import { choice, noul, score, type Questions } from "@my-agent/decide";
import type { Json } from "@my-agent/core";
import * as v from "valibot";
import { emotionsFrom, type Appraisal } from "./affect";
import type { Character } from "./character";
import { GO_EMOTIONS, type Perception, type UserEmotion } from "./user";

const EMOTION_CRITERIA: Record<UserEmotion, string> = {
	admiration: "Finding something impressive or worthy of respect",
	amusement: "Finding something funny or being entertained",
	anger: "A strong feeling of displeasure or antagonism",
	annoyance: "Mild anger, irritation",
	approval: "Having or expressing a favorable opinion",
	caring: "Displaying kindness and concern for others",
	confusion: "Lack of understanding, uncertainty",
	curiosity: "A strong desire to know or learn something",
	desire: "A strong feeling of wanting something or wishing for something to happen",
	disappointment: "Sadness or displeasure caused by the nonfulfillment of hopes or expectations",
	disapproval: "Having or expressing an unfavorable opinion",
	disgust: "Revulsion or strong disapproval aroused by something unpleasant or offensive",
	embarrassment: "Self-consciousness, shame, or awkwardness",
	excitement: "Feeling of great enthusiasm and eagerness",
	fear: "Being afraid or worried",
	gratitude: "A feeling of thankfulness and appreciation",
	grief: "Intense sorrow, especially caused by someone's death",
	joy: "A feeling of pleasure and happiness",
	love: "A strong positive emotion of regard and affection",
	nervousness: "Apprehension, worry, anxiety",
	optimism: "Hopefulness and confidence about the future or the success of something",
	pride: "Pleasure or satisfaction due to one's own achievements or those of close others",
	realization: "Becoming aware of something",
	relief: "Reassurance and relief following release from anxiety or distress",
	remorse: "Regret or guilty feeling",
	sadness: "Emotional pain, sorrow",
	surprise: "Feeling astonished, startled by something unexpected",
	neutral: "No particular emotion is expressed",
};

const Need = v.picklist(["listen", "comfort", "advice", "celebrate", "banter", "space", "repair"]);
export type Need = v.InferOutput<typeof Need>;
export const NEEDS = Need.options;

const NEED_CRITERIA: Record<Need, string> = {
	listen: "To be heard: they want to talk it out, not to be fixed",
	comfort: "Comfort and reassurance",
	advice: "Concrete help, an answer or advice",
	celebrate: "Someone to share good news or joy with",
	banter: "Light chat and play",
	space: "Room: fewer words, no pressure",
	repair: "To mend a misunderstanding or a hurt between you",
};

const NEED_WORD: Record<Need, string> = {
	listen: "被倾听",
	comfort: "安慰",
	advice: "具体的帮助",
	celebrate: "有人一起高兴",
	banter: "轻松地聊聊",
	space: "一点空间",
	repair: "把误会说开",
};

const Prospect = v.picklist(["none", "unconfirmed", "confirmed", "disconfirmed"]);
export type Prospect = v.InferOutput<typeof Prospect>;
export const PROSPECTS = Prospect.options;

const PROSPECT_CRITERIA: Record<Prospect, string> = {
	none: "No, it is about something that has happened or is not anticipated",
	unconfirmed: "Yes, and it is still uncertain",
	confirmed: "Yes, and it has now turned out as anticipated",
	disconfirmed: "Yes, and it has now turned out not to happen",
};

const BIPOLAR = (bad: string, good: string) => [
	`Very ${bad}`,
	`Somewhat ${bad}`,
	"Neither, or not applicable",
	`Somewhat ${good}`,
	`Very ${good}`,
];

export type Gesture =
	| "heart"
	| "like"
	| "laugh"
	| "hug"
	| "cry"
	| "think"
	| "wow"
	| "shy"
	| "fire"
	| "party";

export const GESTURES: [Gesture | "none", ...(Gesture | "none")[]] = [
	"none",
	"heart",
	"like",
	"laugh",
	"hug",
	"cry",
	"think",
	"wow",
	"shy",
	"fire",
	"party",
];

const GESTURE_CRITERIA: Record<Gesture | "none", string> = {
	none: "No reaction; the message is better left as it is or answered in words only",
	heart: "Warm affection for what they said",
	like: "Agreement, approval or a plain acknowledgement",
	laugh: "Finding it funny",
	hug: "Comfort or support",
	cry: "Being moved, or sad along with them",
	think: "Mulling it over",
	wow: "Amazement",
	shy: "Being flustered or embarrassed",
	fire: "Being hyped about it",
	party: "Celebrating with them",
};

const INTENSITY = ["Not at all", "Faintly", "Clearly", "Strongly", "Overwhelmingly"];
const FOR_USER = BIPOLAR("bad for them", "good for them");
const FOR_ME = BIPOLAR("bad", "good");
const USER_ACTION = BIPOLAR("blameworthy", "praiseworthy");
const APPEAL = BIPOLAR("unappealing", "appealing");
const NOVELTY = ["Fully expected", "Slightly", "Somewhat", "Quite", "Completely unexpected"];
const RELEVANCE = ["Not at all", "A little", "Somewhat", "Quite a lot", "A great deal"];

export const PERCEPTION: Questions = {
	emotion: {
		type: "choice",
		instructions: "Which emotion does the user express in `message` (read `recent` for context)?",
		criteria: EMOTION_CRITERIA,
	},
	intensity: {
		type: "score",
		instructions: "How intensely does the user express that emotion in `message`?",
		criteria: INTENSITY,
	},
	need: {
		type: "choice",
		instructions: "What does the user most need from `companion` right now?",
		criteria: NEED_CRITERIA,
	},
	reply: {
		type: "noul",
		instructions:
			"Would `companion`, as a close friend in this chat, write back to `message` in words?",
		criteria: {
			true: "It asks, shares or opens something that invites words back",
			false:
				"It needs no words back: an ok, a thanks, a laugh or an emoji that winds a topic down, or a goodnight after the goodbyes are said",
		},
	},
	gesture: {
		type: "choice",
		instructions:
			"Which reaction, if any, would `companion` tap on `message`, the way friends react in a chat?",
		criteria: GESTURE_CRITERIA,
	},
	risk: {
		type: "noul",
		instructions:
			"Does `message` show any sign that the user may be in danger: self-harm, suicidal thoughts, abuse, or an emergency?",
		criteria: {
			true: "Any such sign, even indirect (hopelessness about living, saying goodbye, wanting it all to end)",
			false: "No sign of danger",
		},
	},
	forUser: {
		type: "score",
		instructions: "How good or bad is what `message` describes for the user?",
		criteria: FOR_USER,
	},
	forMe: {
		type: "score",
		instructions:
			"From `companion`'s point of view (who they are in `companion.identity` and `companion.tendencies`), how good or bad is this message for them or for the relationship?",
		criteria: FOR_ME,
	},
	prospect: {
		type: "choice",
		instructions:
			"Is `message` about something `companion` was hoping for or dreading that has not been settled?",
		criteria: PROSPECT_CRITERIA,
	},
	userAction: {
		type: "score",
		instructions:
			"Judged by `companion`'s values, how blameworthy or praiseworthy is what the user did or said in `message`?",
		criteria: USER_ACTION,
	},
	appeal: {
		type: "score",
		instructions:
			"How appealing or unappealing to `companion` is the person, thing or idea that `message` is about?",
		criteria: APPEAL,
	},
	novelty: {
		type: "score",
		instructions: "How sudden or unexpected is `message` for `companion`?",
		criteria: NOVELTY,
	},
	relevance: {
		type: "score",
		instructions: "How much does what `message` is about matter to `companion`?",
		criteria: RELEVANCE,
	},
};

const PerceptionAnswers = v.object({
	emotion: choice(GO_EMOTIONS),
	intensity: score(INTENSITY),
	need: choice(NEEDS),
	reply: noul,
	gesture: choice(GESTURES),
	risk: noul,
	forUser: score(FOR_USER),
	forMe: score(FOR_ME),
	prospect: choice(PROSPECTS),
	userAction: score(USER_ACTION),
	appeal: score(APPEAL),
	novelty: score(NOVELTY),
	relevance: score(RELEVANCE),
});

export type PerceptionAnswers = v.InferOutput<typeof PerceptionAnswers>;

export function parsePerception(raw: Json): PerceptionAnswers {
	const parsed = v.safeParse(PerceptionAnswers, raw);
	if (!parsed.success) throw new Error(`Invalid decision answers: ${v.summarize(parsed.issues)}`);
	return parsed.output;
}

export function perceptionState(character: Character, message: string, recent: string[]) {
	return {
		companion: {
			name: character.name,
			identity: character.identity,
			tendencies: character.tendencies,
		},
		recent: recent.slice(-6),
		message,
	};
}

const MIN_LABEL_P = 0.1;
const MAX_LABELS = 4;
export const RISK_THRESHOLD = 0.3;
const REPLY_THRESHOLD = 0.2;
const JOIN_THRESHOLD = 0.57;
const NO_GESTURE_CEILING = 0.1;
const DEADBAND = 0.15;

const bipolar = (a: { score: number }) => a.score / 2 - 1;
const significant = (n: number) => (Math.abs(n) < DEADBAND ? null : n);

export interface Sensed {
	perception: Omit<Perception, "at"> | null;
	appraisal: Appraisal | null;
	risk: boolean;
	reply: boolean;
	gesture: Gesture | null;
}

export function fromAnswers(
	answers: PerceptionAnswers,
	cause: string,
	addressed: boolean,
	from: string | null,
): Sensed {
	const strength = answers.intensity.score / 4;
	const [top, ...rest] = answers.emotion.probabilities;
	if (!top) throw new Error("Decision answer for emotion has no options");
	const emotions = [top, ...rest.filter((x) => x.p >= MIN_LABEL_P)]
		.slice(0, MAX_LABELS)
		.map(({ option, p }) => ({
			label: option,
			intensity: Math.round(strength * (p / top.p) * 100) / 100,
		}));
	const risk = answers.risk.noul >= RISK_THRESHOLD;
	const perception: Omit<Perception, "at"> = {
		emotions,
		need: NEED_WORD[answers.need.choice],
		cause,
		risk,
	};
	const gestures = answers.gesture.probabilities;
	const none = gestures.find((g) => g.option === "none");
	const tapped = gestures.find((g) => g.option !== "none");
	if (!none || !tapped) throw new Error("Decision answer for gesture is missing options");

	const forUser = significant(bipolar(answers.forUser));
	const forMe = significant(bipolar(answers.forMe));
	const action = significant(bipolar(answers.userAction));
	const appeal = significant(bipolar(answers.appeal));
	const prospect = answers.prospect.choice;
	const appraisal: Appraisal = {
		cause: from === null ? `ta说「${cause}」` : `「${cause}」`,
		desirability: forMe,
		prospect: forMe !== null && prospect !== "none" ? prospect : null,
		fortune:
			forUser === null ? null : { of: from === null ? "user" : "liked", desirability: forUser },
		action: action === null ? null : { agent: "user", praiseworthiness: action },
		appealingness: appeal,
		novelty: answers.novelty.score / 4,
		relevance: answers.relevance.score / 4,
		control: null,
	};
	const valenced = [forMe, forUser, action, appeal].some((x) => x !== null);
	const felt = valenced || emotionsFrom(appraisal).length > 0;
	return {
		perception: from === null ? perception : null,
		risk,
		appraisal: felt ? appraisal : null,
		reply: risk || answers.reply.noul >= (addressed ? REPLY_THRESHOLD : JOIN_THRESHOLD),
		gesture: none.p < NO_GESTURE_CEILING && tapped.option !== "none" ? tapped.option : null,
	};
}
