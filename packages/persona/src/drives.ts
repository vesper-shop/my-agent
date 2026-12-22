import type { Traits } from "./traits";

export type Drive = "connection" | "curiosity" | "expression";
export type Drives = Record<Drive, number>;

const RELEASED = 0.3;

export const DRIVES: Drive[] = ["connection", "curiosity", "expression"];

export function advanceDrives(drives: Drives, traits: Traits, elapsedMs: number): Drives {
	const hours = Math.max(0, elapsedMs) / 3_600_000;
	const grow = (d: Drive) => Math.min(1, drives[d] + traits.driveGrowth[d] * hours);
	return {
		connection: grow("connection"),
		curiosity: grow("curiosity"),
		expression: grow("expression"),
	};
}

export function satisfy(drives: Drives, drive: Drive, amount: number): Drives {
	return { ...drives, [drive]: Math.max(0, drives[drive] - amount) };
}

export const release = (drives: Drives): Drives => ({
	connection: drives.connection * RELEASED,
	curiosity: drives.curiosity * RELEASED,
	expression: drives.expression * RELEASED,
});

export function strongest(drives: Drives): Drive {
	return DRIVES.reduce((best, d) => (drives[d] > drives[best] ? d : best));
}
