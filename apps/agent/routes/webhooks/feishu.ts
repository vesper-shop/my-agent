import { defineHandler } from "void";
import { webhook } from "#webhook";

const receive = webhook("feishu");

export const POST = defineHandler((c) => receive(c.req.raw));
