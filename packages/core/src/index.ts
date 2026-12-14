import { toJsonSchema, type JsonSchema } from "@valibot/to-json-schema";
import * as v from "valibot";

export { clip, pundit, untrusted } from "./text";
export { DAY, HOUR, MINUTE, minutesOf, zone, type Zone } from "./time";

export type Json = string | number | boolean | null | Json[] | { [key: string]: Json };

export const Json: v.GenericSchema<Json> = v.lazy(() =>
	v.union([
		v.string(),
		v.number(),
		v.boolean(),
		v.null(),
		v.array(Json),
		v.record(v.string(), Json),
	]),
);

export type SqlValue = string | number | null | ArrayBuffer;

export interface Sql {
	exec(query: string, ...bindings: SqlValue[]): { toArray(): Record<string, SqlValue>[] };
}

export interface Module {
	name: string;
	tools: Tool[];
	prompt: (() => string | Promise<string>) | null;
	brief: (() => string) | null;
	presence: (() => Json) | null;
}

export function presence(modules: Module[]): Record<string, Json> {
	return Object.fromEntries(
		modules.flatMap((m) => (m.presence === null ? [] : [[m.name, m.presence()]])),
	);
}

export const To = v.pipe(
	v.nullable(v.pipe(v.number(), v.integer())),
	v.description(
		"The #n of the message you are answering; it goes to the chat that message came from. null when you speak up on your own, which goes to your private chat with them",
	),
);

export interface Tool {
	name: string;
	description: string;
	parameters: JsonSchema;
	ends: boolean;
	execute(args: Json): Promise<string>;
}

export function tool<S extends v.GenericSchema>(
	name: string,
	description: string,
	schema: S,
	run: (args: v.InferOutput<S>) => Promise<string>,
): Tool {
	return {
		name,
		description,
		parameters: toJsonSchema(schema),
		ends: false,
		async execute(args) {
			const parsed = v.safeParse(schema, args);
			if (!parsed.success)
				throw new Error(`Invalid ${name} arguments: ${v.summarize(parsed.issues)}`);
			return run(parsed.output);
		},
	};
}
