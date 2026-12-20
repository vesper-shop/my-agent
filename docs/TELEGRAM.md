# Telegram

How the Bot API models places and how `packages/telegram` maps them. Each fact is checked against the Bot API docs (`@grammyjs/types`), telegram-bot-api (`Client.cpp`) and TDLib.

## Chats

| `chat.type`  | What it is                                | Updates we take                    |
| ------------ | ----------------------------------------- | ---------------------------------- |
| `private`    | A direct chat; `chat.id` is the user's id | `message`, `message_reaction`      |
| `supergroup` | A group; `is_forum` when it has topics    | `message`, `message_reaction`      |
| `channel`    | Her channel                               | `chat_join_request`, `chat_member` |
| `group`      | A basic group: no threads, no topics      | `message`                          |

A channel post reaches us as its automatic forward in the linked discussion group, not as `channel_post`.

## Threads

Inbound `message_thread_id` means one of two things:

- **Forum topic**: `is_topic_message` is true and the id is the topic.
- **Reply thread**: in any supergroup a reply carries its thread's root (TDLib `MessageReplyHeader`), so a thread id alone is not a comment.

A **post** is the automatic forward (`is_automatic_forward`) and roots its comment thread; a **comment** is a message whose thread root is a post. Message ids are per chat, so posts are kept per chat.

## Sending

- `message_thread_id` is for forum topics only: a non-forum supergroup drops it silently (`check_message_topic`), a private chat fails without a real topic.
- A reply with no topic gets no `top_msg_id` (`MessageInputReplyTo::get_input_reply_to`), so it threads under the message it answers. A bot reaches a comment thread only by replying to its post; a reply to a comment lands in the main chat. In comments we always reply to the post, with `allow_sending_without_reply: false`.
- `sendChatAction` cannot reach a comment thread: no typing in comments.

So `topic` becomes `message_thread_id`, and `post` the reply in place of `quote`.

## Reactions, commands, members

- `message_reaction` needs the bot as admin and the update in `allowed_updates`. Anonymous reactions (`actor_chat`) are dropped. A bot sets one reaction a message.
- Commands are `bot_command` entities at offset 0; `/cmd@other_bot` is not ours.
- `approveChatJoinRequest` and `declineChatJoinRequest` answer a `chat_join_request`. A request already handled or withdrawn gives `HIDE_REQUESTER_MISSING`; approving someone already in gives `USER_ALREADY_PARTICIPANT`.
- `chat_member` reports every membership change, ours and the owner's in Telegram alike, when the bot is admin and the update is in `allowed_updates`. In is `creator`, `administrator`, `member`, or `restricted` with `is_member`.
- `unbanChatMember` without `only_if_banned` removes a member without a ban.

## References

- [Bot API](https://core.telegram.org/bots/api): every method and type above, `Update`, `Message`, `MessageEntity`, `ReplyParameters`.
- [Webhooks](https://core.telegram.org/bots/webhooks) and `setWebhook`'s `secret_token`, checked as `X-Telegram-Bot-Api-Secret-Token`.
- [grammY](https://grammy.dev): the `Api` client and the bundled Bot API types.
