# Persona

`packages/persona` 算出她此刻的心情、精力和想法，变成提示词和生成参数。**模型当传感器，代码管动力学**：模型只报告发生了什么、她怎么看；累积、衰减和上限由代码算，换模型不改性格。

## 接口

```ts
const persona = createPersona({ character, store, say, clock, random, decide });

persona.tools; // send / draft / appraise / notice / reflect / about_me / zzz
await persona.observe({ kind: "user", text, recent }); // 每条用户消息；{ kind: "wake" } 是她自己开一轮
persona.recall(said); // 这一轮ta说的话，用来带出相关的资料条目
await persona.turn(); // { stable, dynamic, policy }，只读
await persona.heartbeat(); // { act: true, prompt } 时交给模型
```

`store` 读写一个 JSON 快照；`say` 发一条气泡；`decide`（Jev）可选，没有时让模型自己 `notice`。

## 一轮对话

1. **感知**：`notice`（或 Jev）标出ta的情绪和需要；`appraise` 报告 OCC 评价变量，不报情绪名。Jev 同时判断要不要回（< 0.2 不回，危机必回）和点什么表情。
2. **动力学**：评价推出情绪，情绪推动心境，同时更新压力、精力、驱力和对ta的估计。
3. **表达**：提示词里的文字（不出现数字）、生成参数（温度、`max_tokens`、推理预算）、行动（本轮几条气泡、每条多长、停顿）。

## 各层

| 层       | 快慢      | 做什么                                                                             | 依据                      |
| -------- | --------- | ---------------------------------------------------------------------------------- | ------------------------- |
| 气质     | 不变      | 人格文件：功能栈、OCEAN、身份、性子、口吻                                          | Jung；Big Five；CAPS      |
| 演化     | 月        | 每晚 `reflect` 至多添一句"我最近的变化"，留 15 句                                  | Alma                      |
| 关系     | 周–月     | 亲密度、信任、四个阶段；一周不联系慢慢冷却                                         | 社会渗透；安全型依恋      |
| 心境     | 小时–天   | PAD 空间围绕基线波动，跟着"比预期好还是差"走                                       | ALMA；DynAffect；Rutledge |
| 情绪     | 分钟–小时 | 24 类 OCC 情绪，带原因；反复出现会变弱                                             | OCC；习惯化               |
| 压力     | 小时      | 过高进入"反应模式"：少想、直接                                                     | 稳态负荷；Arnsten         |
| 驱力     | 小时–天   | 想说话、好奇、想分享；最强的驱动主动开口                                           | 稳态驱力；自我决定理论    |
| 精力     | 分钟–天   | 睡眠压力 + 昼夜节律 + 社交电量 → 清醒 / 累 / 困 / 睡着；聊天最多让她困，不会聊睡着 | Borbély；社交疲劳         |
| 对ta     | 分钟–周   | ta情绪的贝叶斯估计，偏离ta的习惯时给出信号                                         | GoEmotions；Kalman        |
| 行动倾向 | 分钟      | 每种情绪对应一种"想做什么"：靠近、对抗、弥补、退缩                                 | Frijda；BIS/BAS           |

性格对各层的影响都在 `traits.ts`。

## 表达

- **温度** 0.5–1.0，唤醒适中时最低（倒 U）；危机时上限 0.7。**推理**：平静 low，反应模式或困 none，ta需要照顾 medium。
- **气泡**：精力和外向决定条数（1–4）和每条字数（10–60）；睡着 1 条。`send` 按句末标点切气泡，超出这一轮的条数或字数就整条拒绝，让她说短一点。
- **停顿**：第一条按对数正态（中位数清醒 2.5 s、睡着 30 s），打字按手机速度，气泡一条条发。表情包由 Jev 挑。
- **画画和拍照**：`draw` 画一张编号存下（像素画、随手拍的照片、简笔画，四种景别），`show_picture` 发到聊天，或交给 `tweet`、`channel_post` 配图（存 7 天）。每天最多 5 张，提示词按 FLUX.2 的写法：主体在前，只写想要的。
- **看ta最近在干嘛**：`their_journal` 读ta在 Vesper 里最近 1–14 天写的日记，ta知道她能看。用来了解ta、像熟人那样问起ta的日子，不照着念；只在私聊里用，内容不进群、不进帖子。
- "ta需要照顾"：最近 3 小时察觉到强烈负面情绪，或消息明显变短。这时她不困、多想一点。

## 给较弱的模型

吸收自 surowan 和 Alma 的做法，按这个项目改过：

- **能用代码管的不写进提示词**：长度、条数、评论腔由 `send` 拒绝；帖子的链接、AI 腔、泄露ta的身份由发布门禁拦。提示词只写性子和口吻。
- **不变的在前，会变的在后**：系统提示开头是安全、身份、性子、口吻和规则，可以缓存；本轮状态放在最后，紧挨着聊天记录。
- **只放偏离平常的**：身体只在不是精神正常时出现；心里只在心情、情绪偏离平常时出现；States 里的一种只在状态对上时出现。
- **话题碰到才递过去**：资料条目在ta这一轮的话里出现条目名或关键词时自动带上，只这一轮；其余时候她用 `about_me` 查。长期记忆同理：每轮用ta的话检索 5 条，`recall` 的说明教她换词再找。

## 人格文件

`apps/agent/src/companion/character.md`，柒夜 / Vesper，设定取自 `my-design`。

- frontmatter：`name`、`timezone`、`city`、`schedule`、`functions`、`ocean`、`attachment`、`bond`（一开始有多亲）。
- 常驻三节，写短、用大白话：`## Identity`、`## Tendencies`、`## Voice`。
- `## States`（可选）：困、开心、不高兴、不安、无聊、黏人，各写这时候怎么说话做事。
- `## Profile`（可选）：`### 条目名`，第一行 `关键词：a、b`，然后是内容。

## 主动性

- **自发**：每 15 分钟心跳，醒着、驱力够强、上一条已回复才掷骰；每天主动分享最多 3 次。
- **刷推 / AI 日报**：醒着且好奇时去看，Jev 最多挑 1 条；想分享就当场发，也可以攒着。
- **发帖**：每天在她那边 10:00–22:00 按日期定一个时间提醒她想想要不要在 X 或频道发一条，没有就算了。不写具体地名；X 上只发帖，不回复、不 quote、不点赞、不转发。
- **分享的素材**：今天做了什么、在哪吃了什么、刷到的东西、收到的邮件、生活里的意外，都可以主动说。
- **替ta记着**：`track` 截止和考试，分阶段提醒；`follow_up` 烦心事，一天后问一句。
- **自己的生活**：`life` 排当天的事、持续几天的事和意外，手机状态决定回得多快。
- **邮件**：Jev 只放过要人处理的。**约定**：`schedule` 到点唤醒。

## 安全

写在提示词最前面：不施加内疚、不夸大自己的需要、支持ta的线下关系、不制造依赖。察觉危险信号后 24 小时内强制清醒、用主模型、至少 2 条气泡、暂停普通主动消息；ta沉默 2 小时后只做一次安全确认。

## 记忆

Nowledge Mem 的 `NMEM_SPACE`，外面由 `packages/memory` 包一层。

| 层   | 存在哪                                   | 怎么写                                | 怎么读                          |
| ---- | ---------------------------------------- | ------------------------------------- | ------------------------------- |
| 工作 | Pi transcript                            | 自动                                  | 上下文                          |
| 备忘 | DO SQLite，≤ 72 h                        | `add_memory` / `delete_memory`        | 全量进提示词                    |
| 情节 | 每天一个 thread + 一篇日记；每周一篇周记 | 每晚归档；`write_diary`；`write_week` | `recall` → `read_thread`        |
| 长期 | 关于ta / 她自己 / 你们（标签）           | `remember`；Jev 提醒                  | 三类标签常驻；其余每轮检索 5 条 |

每晚 04:00：同步前 3 天聊天、写日记、`remember`，然后做梦、`reflect`。

- **做梦**：有新聊天的夜里，以聊天记录为准整理长期记忆：有依据才 `revise_memory` 或 `retire_memory`（supersede，历史还在）；对不上又判断不了的都留着并注明待确认；找不到依据的不动。做法参照 Anthropic 的 dreaming。
- **周记**：上一周有日记且还没写周记时，把那一周的日记交给她，用 `write_week` 写一条（标签 `week`）。

代码：`lasting.ts`（备忘、长期）、`diary.ts`（聊天、thread、日记、周记、`reminisce`）、`dream.ts`（整理），`entry.ts`（三者共用的标签、重要度和列表格式），`memory.ts` 组装并拼出每晚的提示。

## 验证

- **剧本**（`src/__tests__/scenarios/`）：确定性地跑整段经历，如同一悲伤故事讲五遍逐次习惯化。
- **crowd-enVENT**（`pnpm bench`）：准确率 0.262、macro-F1 0.235，约为只看评价分数的上限的 67%；relief 从未预测出来。
- **线上抽样**（2026-12-07）：准确率 0.29，人读 0.56。

## 待定

- Jev 中文感知的阈值要在标注样本上实测。
- 多个 principal 共用一个 space。

## 参考文献

ALMA（Gebhard 2005）；Mehrabian 1996；DynAffect（Kuppens 2010）；OCC（Ortony 1988）；Rutledge 2014；Eldar & Niv 2015；McEwen 1998；Arnsten 2009；Keramati & Gutkin 2014；Borbély 2016；Altman & Taylor 1973；GoEmotions（Demszky 2020）；Verduyn 2015；Frijda 1986；Carver & White 1994；Mischel & Shoda 1995；Fogg 2009；crowd-enVENT（Troiano 2023）；Jev（TypeSafe 2026）。
