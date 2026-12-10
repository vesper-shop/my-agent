import type { Post, Story } from "@my-agent/world";
import type { Decide } from "@my-agent/decide";
import type { Notice } from "@my-agent/events";
import type { Sql } from "@my-agent/core";
import { triageMail, type Mail, type Markdown } from "./mail";
import { createShare } from "./share";

export { Mail, type Delivered, type Markdown } from "./mail";

export interface Triage {
	mail(mail: Mail): Promise<Notice | null>;
	posts(posts: Post[], recent: string[]): Promise<Notice[]>;
	news(stories: Story[], recent: string[]): Promise<Notice[]>;
}

export interface TriageOptions {
	decide: Decide | null;
	sql: Sql;
	markdown: Markdown;
}

export function createTriage({ decide, sql, markdown }: TriageOptions): Triage {
	return { mail: triageMail(decide, sql, markdown), ...createShare(decide) };
}
