import type { Sql } from "@my-agent/core";
import * as v from "valibot";

export type Act = "post" | "channel";

const SCHEMA = [
	"CREATE TABLE IF NOT EXISTS social_acts (id TEXT NOT NULL, kind TEXT NOT NULL, at INTEGER NOT NULL, requested INTEGER NOT NULL CHECK (requested IN (0, 1)))",
	"CREATE INDEX IF NOT EXISTS social_acts_kind_at ON social_acts (kind, at)",
	"DROP TABLE IF EXISTS social_seen",
];

const REPLIES_ERA = [
	"DROP INDEX IF EXISTS social_acts_kind",
	"ALTER TABLE social_acts DROP COLUMN target",
	"DELETE FROM social_acts WHERE kind NOT IN ('post', 'channel') OR id IS NULL",
];

const TEXT = "ALTER TABLE social_acts ADD COLUMN text TEXT";
const RECENT = 8;

const Last = v.object({ at: v.nullable(v.number()) });
const Texts = v.array(v.object({ text: v.string() }));

export type Ledger = ReturnType<typeof createLedger>;

export function createLedger(sql: Sql) {
	for (const statement of SCHEMA) sql.exec(statement);
	if (
		sql.exec("SELECT 1 FROM pragma_table_info('social_acts') WHERE name = 'target'").toArray()
			.length
	)
		for (const statement of REPLIES_ERA) sql.exec(statement);
	if (
		!sql.exec("SELECT 1 FROM pragma_table_info('social_acts') WHERE name = 'text'").toArray().length
	)
		sql.exec(TEXT);
	const exists = (query: string, ...params: string[]) =>
		sql.exec(query, ...params).toArray().length > 0;
	return {
		record(kind: Act, id: string, at: number, requested: boolean, text: string) {
			sql.exec(
				"INSERT INTO social_acts (id, kind, at, requested, text) VALUES (?, ?, ?, ?, ?)",
				id,
				kind,
				at,
				Number(requested),
				text,
			);
		},
		recent: () =>
			v
				.parse(
					Texts,
					sql
						.exec(
							"SELECT text FROM social_acts WHERE text IS NOT NULL ORDER BY at DESC LIMIT ?",
							RECENT,
						)
						.toArray(),
				)
				.map((r) => r.text),
		mine: (kind: Act, id: string) =>
			exists("SELECT 1 FROM social_acts WHERE kind = ? AND id = ?", kind, id),
		last(kinds: Act[]) {
			const marks = kinds.map(() => "?").join(", ");
			const [row] = sql
				.exec(
					`SELECT max(at) AS at FROM social_acts WHERE requested = 0 AND kind IN (${marks})`,
					...kinds,
				)
				.toArray();
			return v.parse(Last, row).at;
		},
	};
}
