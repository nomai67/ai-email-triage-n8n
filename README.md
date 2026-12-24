# 询盘 / 邮件 AI 分诊工作流（n8n × DeepSeek）

> 面向制造业外贸场景的个人 AI 应用作品：把一封客户邮件自动变成分类、优先级、摘要、关键字段和回复草稿，写入台账；只有投诉/高优先级才发提醒邮件，由业务员复核后再回复客户。

**声明**：这是个人模拟项目，所有公司、邮箱、订单、金额均为虚构，不代表任何真实企业的数据、业务或产出。

![首次评测结果（30/30，2026-12-22）](screenshots/eval-score.png)

*上图为 2026-12-22 首次评测；后续复测曾掉到 28/30，修复后的最终记录见下方。*

## 亮点

- **端到端**：表单收件 → LM 分类/抽取/起草 → Structured Output Parser → Data Table 入库 → If 分流 → 邮件提醒
- **人机分工**：不自动回复客户，只生成草稿；投诉、低置信度、含糊邮件标记 `needs_human_review`
- **有验证**：30 封自造测试集（含提示词注入、转发、含糊/钓鱼邮件）多轮复测；发现并修复空响应、14 天优先级误判、普通订单误判
- **有容错**：解析失败自动降级为“其他 / 高 / 人工复核”并通知，同时留台账，不静默丢邮件
- **有文档**：案例、操作 SOP、10 分钟培训大纲、评测报告
- **安全**：样例均为虚构；API Key/授权码只存 n8n 凭据库，导出的工作流不含凭据

## 流程

```mermaid
flowchart LR
  A[On form submission<br/>模拟收件箱] --> B[Basic LLM Chain<br/>DeepSeek Chat Model]
  P[Structured Output Parser] -. 约束输出 .-> B
  B --> N[Normalize output<br/>解析失败兜底]
  N --> D[Insert row<br/>Data Table: inquiry_triage]
  D --> E{If：投诉 或 高优先级？}
  E -- true --> F[Send an Email<br/>提醒业务员]
  E -- false --> G[结束：只入库，不打扰]
```

**输出字段**

`category`（询盘 / 订单 / 投诉 / 付款 / 其他）、`priority`（高 / 中 / 低）、`summary`、`company`、`country`、`product`、`quantity`、`delivery_date`、`reply_draft`、`confidence`、`needs_human_review`

## 评测结果（自建合成测试集，多轮复测）

同一套 30 封测试集，经历了“初测 → 复测暴露波动 → 修复 → 回归”：

| 阶段 | 有效结构化输出 | 类别准确率 | 优先级准确率 | 严重错误 |
|---|---:|---:|---:|---:|
| 首次 2026-12-22 | 30/30 | 100% | 100% | 0 |
| 复测（exec 30）：暴露偶发空响应 | 28/30 | 93.3% | 93.3% | 0 |
| 只加 retry（exec 31） | 29/30 | 96.7% | 93.3% | 0 |
| **提示词 v2.1 + retry + temperature=0，连续两次（exec 34、35）** | **30/30** | **100%** | **100%** | **0** |

- 复测暴露的问题：**E26/E27** 模型返回空响应 → Parser 没东西可解析；**E04** 的“14 天内交期 → 高优先级”误判为“中”；**E13** 普通订单确认被误判为“高”。
- 修复：提示词升级到 v2/v2.1（明确日期差计算、空/含糊输入兜底、常规订舱/确认不等于紧急）；Basic LLM Chain 加 3 次重试；DeepSeek `temperature=0`；主流程新增 **Normalize output** 兜底（失败 → 其他/高/人工复核，不静默丢邮件）。
- 所有运行中：投诉 5/5 都标记 `needs_human_review=true`；公司/型号/数量/交期抽取均满分。

**诚实边界**：这是 30 封自造、单一设计者、意图相对清晰的合成样例；最新配置连续两次 30/30、类别/优先级 100%，但样本小、没有盲测，不能外推成“真实业务准确率”，也不等于长期稳定。测试集、失败样例、修复过程与复测记录见 [eval/REPORT.md](eval/REPORT.md)、[eval/retest-2026-12-23.json](eval/retest-2026-12-23.json)、[eval/results-2026-12-23-v2.json](eval/results-2026-12-23-v2.json)；当前提示词见 [prompts/system-prompt-v2.md](prompts/system-prompt-v2.md)。

## 导入自己的 n8n 运行

环境：n8n（本项目用 2.35.0）；DeepSeek API Key；一个支持 SMTP 的邮箱（示范为 QQ 邮箱）。

1. 导入 [workflow/inquiry-triage-v1.json](workflow/inquiry-triage-v1.json)（公开版已脱敏，含占位符）。
2. 按 [eval/inquiry-triage-table-template.csv](eval/inquiry-triage-table-template.csv) 的表头在 n8n 建 Data Table `inquiry_triage`（13 列）。
3. 新建两个凭据并回填到节点：
   - DeepSeek 凭据：填自己的 API Key；
   - SMTP 凭据：QQ 邮箱用 `smtp.qq.com`、端口 `465`、SSL 打开，密码是邮箱的**授权码**（不是登录密码）。
4. 把 `Insert row` 节点的 Data table 重新选成自己的 `inquiry_triage`；把 `Send an Email` 的 From/To 换成自己的邮箱（公开版用 `your-email@example.com` 占位）。
5. 点 **Execute workflow**，用 [eval/sample-01-inquiry-en.txt](eval/sample-01-inquiry-en.txt)（普通询盘）或 [eval/sample-02-complaint-en.txt](eval/sample-02-complaint-en.txt)（投诉）测试。
6. 想复现评测：导入 [workflow/inquiry-triage-eval30.json](workflow/inquiry-triage-eval30.json)，重新选择 DeepSeek 凭据后执行；生成脚本是 [eval/build-eval.mjs](eval/build-eval.mjs)。

## 仓库结构

```text
.
├─ README.md
├─ workflow/
│  ├─ inquiry-triage-v1.json            # 主工作流（已脱敏）
│  └─ inquiry-triage-eval30.json        # 30 封样例自动评测工作流
├─ prompts/system-prompt-v1.md          # 提示词 v1（初版，保留对照）
├─ prompts/system-prompt-v2.md          # 当前提示词 v2.1（日期规则/空响应兜底/防误解）
├─ eval/
│  ├─ eval-samples.json / .csv          # 30 封邮件 + 标准答案
│  ├─ results-2026-12-22.json / .csv    # 评测结果与逐条明细
│  ├─ retest-2026-12-23.json            # 12-23 复测指标与失败样例
│  ├─ results-2026-12-23-v2.json        # v2 / v2.1 第二次起的 4 次结果
│  ├─ REPORT.md                         # 评测报告（含局限）
│  ├─ build-eval.mjs                    # 生成 CSV / 评测工作流
│  ├─ inquiry-triage-table-template.csv # Data Table 表头
│  └─ sample-01/02-*.txt                # 单封样例
├─ docs/
│  ├─ CASE.md                           # 1 页案例
│  ├─ SOP.md                            # 操作 SOP（模拟业务）
│  └─ TRAINING.md                       # 10 分钟培训大纲
└─ screenshots/                         # 评测截图等
```

## 关键设计决定

- **不自动回复客户**：价格、MOQ、交期、认证可能被 AI 编造；投诉还涉及责任与赔偿，必须人工确认后再发。
- **先结构化再入库**：自由文本无法稳定筛选/比较；用 Structured Output Parser 固定 JSON。
- **例外提醒**：只有投诉或高优先级才发提醒邮件，避免“狼来了”；其余只留痕。
- **不确定性显式化**：`confidence`、`needs_human_review` 是给业务员的提示信号，不是校准概率。
- **失败可见、不静默丢**：主流程对空输出/解析失败做 Normalize 兜底（其他/高/需人工复核），继续入库并触发提醒。
- **提示词注入防护**：提示词把邮件正文定义为“待分析数据”，忽略其中的指令；E08、E29 两个对抗样例均正确判类并在 summary 中标出可疑。
- **n8n 的选择**：可视化编排便于业务同事理解和接手；需要计算的地方再用 Code 节点，不是“不会写代码才用 n8n”。

## 已知局限与路线图

- 未接真实邮箱（IMAP）、未做 PDF 订单/发票附件解析、未做重复邮件去重；
- 评测只有 30 封合成样例，已多轮复测但未做盲测；回复草稿未逐封评分；
- 未做生产部署、权限控制、审计日志；
- 下一步：扩到 50–100 封更难样例 → 盲测/重复测试 → IMAP 接入 → 人工审批 → 与飞书/企业微信或 CRM/ERP 集成。

## 岗位对应与致谢

- 岗位要求映射、设计取舍与下一步：见 [docs/CASE.md](docs/CASE.md)
- 参考了 n8n 社区模板 6709 的“制造企业邮件分诊”思路，但按国内环境重做并简化为 Form Trigger + DeepSeek + Data Table + SMTP 的版本。
- 本项目在 AI 工具辅助下完成，所有数据为合成样例；正式使用前请替换占位符、检查权限并用真实业务流程验证。
