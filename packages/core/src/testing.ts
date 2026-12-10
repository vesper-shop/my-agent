/// <reference types="node" />
import { DatabaseSync } from "node:sqlite";
import * as v from "valibot";
import type { Sql, Tool } from "./index";

const Blob = v.pipe(
	v.instance(Uint8Array),
	v.transform((bytes) => bytes.slice().buffer),
);
const Rows = v.array(v.record(v.string(), v.union([v.string(), v.number(), v.null(), Blob])));

export function nodeSql(): Sql {
	const db = new DatabaseSync(":memory:");
	return {
		exec(query, ...bindings) {
			const statement = db.prepare(query);
			const params = bindings.map((b) => (b instanceof ArrayBuffer ? new Uint8Array(b) : b));
			if (!statement.columns().length) {
				statement.run(...params);
				return { toArray: () => [] };
			}
			const rows = v.parse(Rows, statement.all(...params));
			return { toArray: () => rows };
		},
	};
}

export function toolNamed(tools: Tool[], name: string): Tool {
	const found = tools.find((t) => t.name === name);
	if (!found) throw new Error(`No ${name} tool`);
	return found;
}
