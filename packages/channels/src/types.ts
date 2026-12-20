import * as v from "valibot";

const ChannelName = v.picklist(["telegram", "feishu", "discord"]);
export type ChannelName = v.InferOutput<typeof ChannelName>;

export type Reaction =
	| "heart"
	| "like"
	| "laugh"
	| "hug"
	| "cry"
	| "think"
	| "wow"
	| "shy"
	| "fire"
	| "party";

export const REACTIONS: Reaction[] = [
	"heart",
	"like",
	"laugh",
	"hug",
	"cry",
	"think",
	"wow",
	"shy",
	"fire",
	"party",
];

export interface ChannelAddress {
	chatId: string;
	topic: string | null;
	post: string | null;
}

const Attachment = v.variant("kind", [
	v.object({ kind: v.literal("image"), ref: v.string() }),
	v.object({ kind: v.literal("frame"), ref: v.string(), what: v.picklist(["animation", "video"]) }),
	v.object({
		kind: v.literal("sticker"),
		emoji: v.nullable(v.string()),
		ref: v.nullable(v.string()),
		key: v.string(),
	}),
	v.object({
		kind: v.literal("unreadable"),
		what: v.picklist([
			"voice",
			"audio",
			"video",
			"animation",
			"file",
			"poll",
			"location",
			"contact",
		]),
	}),
]);
export type Attachment = v.InferOutput<typeof Attachment>;
export type Unreadable = Extract<Attachment, { kind: "unreadable" }>["what"];

const Inbound = {
	channel: ChannelName,
	senderId: v.string(),
	eventId: v.string(),
	messageId: v.string(),
	sentAt: v.number(),
};

const InboundText = v.object({
	...Inbound,
	kind: v.picklist(["text", "post"]),
	chatId: v.string(),
	topic: v.nullable(v.string()),
	thread: v.nullable(v.string()),
	text: v.string(),
	attachment: v.nullable(Attachment),
	quoted: v.nullable(v.string()),
	origin: v.nullable(v.string()),
	from: v.nullable(v.string()),
	addressed: v.boolean(),
	direct: v.boolean(),
});
export type InboundText = v.InferOutput<typeof InboundText>;

const InboundReaction = v.object({
	...Inbound,
	kind: v.literal("reaction"),
	chatId: v.nullable(v.string()),
	emoji: v.string(),
});
export type InboundReaction = v.InferOutput<typeof InboundReaction>;

export const InboundMessage = v.variant("kind", [InboundText, InboundReaction]);
export type InboundMessage = v.InferOutput<typeof InboundMessage>;

export const COMMANDS = {
	status: "查看模型、作息与待办任务",
	help: "列出可用命令",
	x: "获取 X 登录链接",
	members: "查看申请人和成员，可加名字、TG id 或 X 用户名筛选",
	approve: "通过一位申请人：/approve <TG id>",
	decline: "拒绝一位申请人并清掉记录：/decline <TG id>",
	remove: "把一位成员移出频道并清掉记录：/remove <TG id>",
} as const;
export type Command = keyof typeof COMMANDS;

export interface InboundCommand {
	kind: "command";
	channel: ChannelName;
	senderId: string;
	eventId: string;
	chatId: string;
	topic: string | null;
	quote: string | null;
	name: Command;
	args: string;
}

export const InboundJoin = v.object({
	kind: v.literal("join"),
	channel: ChannelName,
	senderId: v.string(),
	eventId: v.string(),
	chatId: v.string(),
	name: v.string(),
});
export type InboundJoin = v.InferOutput<typeof InboundJoin>;

export const InboundMember = v.object({
	kind: v.literal("member"),
	channel: ChannelName,
	senderId: v.string(),
	eventId: v.string(),
	chatId: v.string(),
	inside: v.boolean(),
});
export type InboundMember = v.InferOutput<typeof InboundMember>;

export type Inbound = InboundMessage | InboundCommand | InboundJoin | InboundMember;

export type OnMessage = (message: Inbound) => Promise<void>;

export type Published = { id: string; refused: null } | { id: null; refused: string };

export interface Channel {
	send(to: ChannelAddress, text: string, quote: string | null): Promise<string>;
	sticker(to: ChannelAddress, url: string, quote: string | null): Promise<void>;
	photo(to: ChannelAddress, image: Blob, quote: string | null): Promise<string>;
	typing(to: ChannelAddress): Promise<void>;
	react(chatId: string, messageId: string, reaction: Reaction): Promise<void>;
	unsend(chatId: string, messageId: string): Promise<void>;
	image(ref: string): Promise<Blob>;
}

export interface ChannelAdapter {
	channel: Channel;
	webhook(onMessage: OnMessage): (request: Request) => Promise<Response>;
}
