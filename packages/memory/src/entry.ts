import * as v from "valibot";
import type { Recalled } from "./nowledge";

export type About = "them" | "self" | "us";
export const ABOUT: [About, ...About[]] = ["them", "self", "us"];
export const LABEL: Record<About, string> = { them: "profile", self: "self", us: "us" };
export const QUERY: Record<About, string> = { them: "对方", self: "我自己", us: "我们" };
export const Importance = v.pipe(v.number(), v.minValue(0), v.maxValue(1));
export const line = (r: Recalled) => `- ${r.title ? `${r.title}：` : ""}${r.content} [${r.id}]`;
