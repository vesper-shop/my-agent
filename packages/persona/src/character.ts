import * as v from "valibot";
import { parse as parseYaml } from "yaml";

const CognitiveFunction = v.picklist(["Ne", "Ni", "Se", "Si", "Te", "Ti", "Fe", "Fi"]);
export type CognitiveFunction = v.InferOutput<typeof CognitiveFunction>;

const unit = v.pipe(v.number(), v.minValue(0), v.maxValue(1));
const clock = v.pipe(v.string(), v.regex(/^([01]\d|2[0-3]):[0-5]\d$/, "expected HH:MM"));

const Frontmatter = v.object({
	name: v.pipe(v.string(), v.nonEmpty()),
	timezone: v.pipe(v.string(), v.nonEmpty()),
	city: v.nullish(v.pipe(v.string(), v.nonEmpty()), null),
	schedule: v.object({ wake: clock, sleep: clock }),
	functions: v.tuple([CognitiveFunction, CognitiveFunction]),
	ocean: v.object({ O: unit, C: unit, E: unit, A: unit, N: unit }),
	attachment: v.literal("secure"),
	bond: v.object({ intimacy: unit, trust: unit }),
});

export type Ocean = v.InferOutput<typeof Frontmatter>["ocean"];

export const STATES = ["困", "开心", "不高兴", "不安", "无聊", "黏人"] as const;
export type State = (typeof STATES)[number];
const isState = (name: string): name is State => STATES.some((s) => s === name);

export interface Entry {
	name: string;
	keys: string[];
	text: string;
}

export interface Character {
	name: string;
	timezone: string;
	city: string | null;
	schedule: { wake: string; sleep: string };
	stack: [CognitiveFunction, CognitiveFunction, CognitiveFunction, CognitiveFunction];
	type: string;
	ocean: Ocean;
	attachment: "secure";
	bond: { intimacy: number; trust: number };
	identity: string;
	tendencies: string;
	voice: string;
	states: Partial<Record<State, string>>;
	profile: Entry[];
}

const isPerceiving = (f: CognitiveFunction) => f[0] === "N" || f[0] === "S";

const FLIP: Record<CognitiveFunction, CognitiveFunction> = {
	Ne: "Ni",
	Ni: "Ne",
	Se: "Si",
	Si: "Se",
	Te: "Ti",
	Ti: "Te",
	Fe: "Fi",
	Fi: "Fe",
};

const OPPOSITE: Record<CognitiveFunction, CognitiveFunction> = {
	Ne: "Se",
	Ni: "Si",
	Se: "Ne",
	Si: "Ni",
	Te: "Fe",
	Ti: "Fi",
	Fe: "Te",
	Fi: "Ti",
};

export function functionStack(dominant: CognitiveFunction, auxiliary: CognitiveFunction) {
	if (isPerceiving(dominant) === isPerceiving(auxiliary)) {
		throw new Error(`${dominant} and ${auxiliary} must be one perceiving and one judging function`);
	}
	if (dominant[1] === auxiliary[1]) {
		throw new Error(`${dominant} and ${auxiliary} must have opposite attitudes`);
	}
	const stack: Character["stack"] = [
		dominant,
		auxiliary,
		FLIP[OPPOSITE[auxiliary]],
		FLIP[OPPOSITE[dominant]],
	];

	const perceiving = isPerceiving(dominant) ? dominant : auxiliary;
	const judging = isPerceiving(dominant) ? auxiliary : dominant;
	const extraverted = dominant[1] === "e" ? dominant : auxiliary;
	const type = [
		dominant[1] === "e" ? "E" : "I",
		perceiving[0],
		judging[0],
		isPerceiving(extraverted) ? "P" : "J",
	].join("");
	return { stack, type };
}

function sections(body: string): Map<string, string> {
	const result = new Map<string, string>();
	for (const part of body.split(/^## +/m).slice(1)) {
		const end = part.indexOf("\n");
		const heading = end === -1 ? part : part.slice(0, end);
		const text = end === -1 ? "" : part.slice(end + 1);
		result.set(heading.trim().toLowerCase(), text.trim());
	}
	return result;
}

function subsections(text: string): [string, string][] {
	return text
		.split(/^### +/m)
		.slice(1)
		.map((part) => {
			const end = part.indexOf("\n");
			return [
				part.slice(0, end === -1 ? part.length : end).trim(),
				end === -1 ? "" : part.slice(end + 1).trim(),
			];
		});
}

function entry([name, text]: [string, string]): Entry {
	const match = /^关键词：(.+)\n([\s\S]+)$/.exec(text);
	if (!match) throw new Error(`Profile entry ${name} needs a 关键词 line and some text`);
	const [, keys, body] = v.parse(v.tuple([v.string(), v.string(), v.string()]), match);
	return {
		name,
		keys: keys
			.split("、")
			.map((k) => k.trim())
			.filter(Boolean),
		text: body.trim(),
	};
}

function states(text: string): Partial<Record<State, string>> {
	const result: Partial<Record<State, string>> = {};
	for (const [name, body] of subsections(text)) {
		if (!isState(name)) throw new Error(`Unknown state ${name}; use one of ${STATES.join(", ")}`);
		result[name] = body;
	}
	return result;
}

export function parseCharacter(source: string): Character {
	const match = /^---\n([\s\S]*?)\n---\n?([\s\S]*)$/.exec(source);
	if (!match) throw new Error("Persona file must start with a YAML frontmatter block");
	const [, yaml, markdown] = v.parse(v.tuple([v.string(), v.string(), v.string()]), match);
	const parsed = v.safeParse(Frontmatter, parseYaml(yaml));
	if (!parsed.success)
		throw new Error(`Invalid persona frontmatter: ${v.summarize(parsed.issues)}`);
	const meta = parsed.output;
	const body = sections(markdown);
	const section = (name: string) => {
		const text = body.get(name.toLowerCase());
		if (!text) throw new Error(`Persona file needs a ## ${name} section`);
		return text;
	};
	const profile = body.get("profile");
	const moods = body.get("states");

	return {
		name: meta.name,
		timezone: meta.timezone,
		city: meta.city,
		schedule: meta.schedule,
		...functionStack(...meta.functions),
		ocean: meta.ocean,
		attachment: meta.attachment,
		bond: meta.bond,
		identity: section("Identity"),
		tendencies: section("Tendencies"),
		voice: section("Voice"),
		states: moods ? states(moods) : {},
		profile: profile ? subsections(profile).map(entry) : [],
	};
}
