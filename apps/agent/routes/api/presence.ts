import { defineHandler } from "void";
import { Companion } from "#durable/companion";

export const GET = defineHandler((c) => Companion.get(c.get("principal")).presence());
