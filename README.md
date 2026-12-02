# dsh-fish-diary

给 [DeepSeek Harness](https://github.com/deepseek-ai/deepseek-harness)（DSH）的日记本插件：一个 `diary` 工具，加每天两次的「今天写没写日记」提醒。

是 [`neko-memory`](https://github.com/) 的周边插件，**不是依赖**——不装它，记忆插件照样能用；装了它，做梦（dream）时会把最近日记压成一条材料。

## 它做什么

- **`diary` 工具**：`write` 写一条、`read` 按日期看、`search` 按关键词找、`list` 最近几条、`forget` 删一条、`stats` 看总数和标签统计。不注入提示词，只在调用时读写本地文件。
- **每日提醒**：默认每天 13:00 和 22:00 各问一次。今天已经写过就换一句「有没有要补的、要改的」；同一小时只问一次，状态落盘，重启不重复。
- **原子写**：先写临时文件再改名，避免写到一半断电留下半本日记；日记文件读不出来时拒绝写入，不会拿空清单把整本覆盖掉。

## 数据

- 日记：`%DSH_HOME%/fish-diary/entries.json`（UTF-8，无 BOM）
- 提醒配置：`%DSH_HOME%/fish-diary/reminder.json`
  ```json
  { "enabled": true, "hours": [13, 22] }
  ```
- 提醒状态与日志：同目录 `reminder-state.json`、`reminder.log`

一条日记长这样：

```json
{ "id": "mx08uor2", "at": "2026-12-02 21:00", "date": "2026-12-02", "text": "…", "tags": ["重要"], "mood": "踏实" }
```

## 安装

```sh
dsh plugin --profile web add github:molonglite/dsh-fish-diary
```

手动安装：把这个目录复制（或软链）到 profile 的 `node_modules/dsh-fish-diary`，再把 `dsh-fish-diary` 加进 profile `package.json` 的 `dsh.profile.bundles`，重启 `dsh web`。

## 许可

MIT，见 [LICENSE](LICENSE)。

## 注意

这个插件用的许愿式编程，我也不知道会不会有什么大问题，建议装上的时候检查一下会不会有什么大问题（）
