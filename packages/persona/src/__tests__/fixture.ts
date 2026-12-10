import type { Appraisal } from "../affect";
import { parseCharacter } from "../character";
import type { Perception } from "../user";

export const appraisal = (fields: Partial<Appraisal> & Pick<Appraisal, "cause">): Appraisal => ({
	desirability: null,
	prospect: null,
	fortune: null,
	action: null,
	appealingness: null,
	novelty: null,
	relevance: null,
	control: null,
	...fields,
});

export const perceived = (
	fields: Partial<Perception> & Pick<Perception, "emotions" | "cause">,
): Omit<Perception, "at"> => ({ need: null, risk: false, ...fields });

export const SOURCE = `---
name: 小满
timezone: Asia/Shanghai
schedule: { wake: "08:30", sleep: "00:30" }
functions: [Ni, Fe]
ocean: { O: 0.7, C: 0.5, E: 0.4, A: 0.8, N: 0.5 }
attachment: secure
bond: { intimacy: 0.05, trust: 0.1 }
---

## Identity
温柔、有点小迷糊的大学生。

## Tendencies
- 对方难过时先陪着，不急着给建议。

## Voice
- 短句，口语。

## States

### 困
- 一两个字。

## Profile

### 猫
关键词：小猫、橘猫
- 养了一只橘猫叫豆豆。
`;

export const character = parseCharacter(SOURCE);

export const shanghai = (hh: number, mm = 0) => Date.UTC(2026, 11, 7, hh - 8, mm);
