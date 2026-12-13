import { DAY, To, tool, zone, type Module, type Sql } from "@my-agent/core";
import * as v from "valibot";
import { prompt, RECORD, SHOTS, STYLES } from "./styles";

export interface DrawOptions {
	sql: Sql;
	clock: () => number;
	timezone: string;
	generate: (prompt: string) => Promise<Blob>;
	show: (image: Blob, text: string, to: number | null) => Promise<void>;
	here: (to: number | null) => boolean;
}

export interface Draw extends Module {
	picture(id: number): Blob | null;
}

const DAILY = 5;
const KEEP = 7 * DAY;

const SCHEMA = `CREATE TABLE IF NOT EXISTS pictures (
	id INTEGER PRIMARY KEY,
	at INTEGER NOT NULL,
	day TEXT NOT NULL,
	record TEXT NOT NULL,
	image BLOB NOT NULL
)`;
const Count = v.tuple([v.object({ n: v.number() })]);
const Kept = v.array(v.object({ record: v.string(), image: v.instance(ArrayBuffer) }));
const Made = v.tuple([v.object({ id: v.number() })]);

const Picture = v.pipe(v.number(), v.integer(), v.description("Number draw gave the picture"));

export function createDraw({ sql, clock, timezone, generate, show, here }: DrawOptions): Draw {
	const local = zone(timezone);
	sql.exec(SCHEMA);
	sql.exec("DROP TABLE IF EXISTS drawings");

	function kept(id: number) {
		const [row] = v.parse(
			Kept,
			sql.exec("SELECT record, image FROM pictures WHERE id = ?", id).toArray(),
		);
		return row
			? { record: row.record, image: new Blob([row.image], { type: "image/jpeg" }) }
			: null;
	}

	return {
		name: "draw",
		prompt: null,
		brief: null,
		presence: null,
		picture(id) {
			const found = kept(id);
			return found === null ? null : found.image;
		},
		tools: [
			tool(
				"draw",
				`Make a picture: when they ask for one, when a picture says it better than words, or to go with a post. It is kept, not sent: then show it in a chat with show_picture, or put its number in tweet or channel_post. pixel: lit pixel art. photo: a phone snapshot of something from your own day, such as what you ate or where you are. doodle: a cute, clumsy drawing; you are no artist, and that is part of the fun. Pick the shot like a photographer would: close-up for one thing up close, overhead for a table or a layout, eye-level for a thing in its place, wide for a whole place. At most ${DAILY} a day, all styles together.`,
				v.object({
					what: v.pipe(
						v.string(),
						v.nonEmpty(),
						v.maxLength(300),
						v.description(
							"What is in the picture, in English: the main subject first, then what it is doing and where, with concrete details (colours, materials, light, time of day)",
						),
					),
					about: v.pipe(
						v.string(),
						v.nonEmpty(),
						v.maxLength(60),
						v.description("The same in a few Chinese words, as you would remember it"),
					),
					style: v.picklist(STYLES),
					shot: v.picklist(SHOTS),
				}),
				async ({ what, about, style, shot }) => {
					const now = clock();
					const day = local.day(now);
					const [{ n }] = v.parse(
						Count,
						sql.exec("SELECT COUNT(*) AS n FROM pictures WHERE day = ?", day).toArray(),
					);
					if (n >= DAILY) return `already made ${DAILY} pictures today; say it in words instead`;
					const image = await generate(prompt(style, shot, what));
					sql.exec("DELETE FROM pictures WHERE at < ?", now - KEEP);
					const [{ id }] = v.parse(
						Made,
						sql
							.exec(
								"INSERT INTO pictures (at, day, record, image) VALUES (?, ?, ?, ?) RETURNING id",
								now,
								day,
								RECORD[style](about),
								await image.arrayBuffer(),
							)
							.toArray(),
					);
					return `picture ${id} is ready; nobody has seen it yet`;
				},
			),
			tool(
				"show_picture",
				"Send a picture you made with draw into a chat.",
				v.object({ picture: Picture, to: To }),
				async ({ picture, to }) => {
					if (!here(to)) return "pictures only show in a chat; put it in a post instead";
					const found = kept(picture);
					if (found === null) return `no picture ${picture}; draw one first`;
					await show(found.image, found.record, to);
					return "picture sent";
				},
			),
		],
	};
}
