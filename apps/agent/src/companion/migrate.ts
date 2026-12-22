import type { Sql } from "@my-agent/core";

const CHANGES = [
	"ALTER TABLE events DROP COLUMN quiet",
	"ALTER TABLE replying DROP COLUMN ref",
	"ALTER TABLE diaries DROP COLUMN written_at",
	"ALTER TABLE weeks DROP COLUMN written_at",
	"ALTER TABLE weeks DROP COLUMN text",
	"ALTER TABLE memos DROP COLUMN created_at",
	"ALTER TABLE messages ADD COLUMN sender TEXT",
];

export interface Storage {
	sql: Sql;
	transactionSync(run: () => void): void;
}

export function migrated(storage: Storage): Sql {
	const { sql } = storage;
	const old = sql
		.exec("SELECT 1 FROM sqlite_master WHERE name = 'events' AND sql LIKE '%quiet%'")
		.toArray();
	if (old.length)
		storage.transactionSync(() => {
			for (const change of CHANGES) sql.exec(change);
		});
	return sql;
}
