import { resting, type Alertness } from "./body";
import { strongest, type Drive, type Drives } from "./drives";

export interface ProactiveLedger {
	day: string;
	sentToday: number;
	misses: number;
	awaitingReply: boolean;
	crisisCheckIn: boolean;
}

export type GateResult =
	| { open: true; drive: Drive; ledger: ProactiveLedger }
	| { open: false; reason: string; ledger: ProactiveLedger };

const DAILY_LIMIT = 3;
const DRIVE_THRESHOLD = 0.6;
const GUARANTEED_AFTER = 7;

export const newLedger = (day: string): ProactiveLedger => ({
	day,
	sentToday: 0,
	misses: 0,
	awaitingReply: false,
	crisisCheckIn: false,
});

export interface GateInput {
	alertness: Alertness;
	away: boolean;
	drives: Drives;
	chance: number;
	ledger: ProactiveLedger;
	day: string;
	roll: number;
}

export function proactiveGate(input: GateInput): GateResult {
	const ledger =
		input.ledger.day === input.day
			? input.ledger
			: { ...newLedger(input.day), awaitingReply: input.ledger.awaitingReply };
	const closed = (reason: string): GateResult => ({ open: false, reason, ledger });

	if (resting(input.alertness)) return closed(`companion is ${input.alertness}`);
	if (input.away) return closed("phone is away");
	if (ledger.awaitingReply) return closed("last proactive message is unanswered");
	if (ledger.sentToday >= DAILY_LIMIT) return closed("daily limit reached");

	const drive = strongest(input.drives);
	const value = input.drives[drive];
	if (value < DRIVE_THRESHOLD) return closed(`strongest drive ${drive} is ${value.toFixed(2)}`);

	const chance = ledger.misses >= GUARANTEED_AFTER ? 1 : input.chance + 0.1 * ledger.misses;
	if (input.roll >= chance) {
		return {
			open: false,
			reason: `missed roll ${input.roll.toFixed(2)} >= ${chance.toFixed(2)}`,
			ledger: { ...ledger, misses: ledger.misses + 1 },
		};
	}
	return { open: true, drive, ledger: { ...ledger, misses: 0 } };
}
