# 问题跟踪：GitHub Issues

需求、规格和任务均为 GitHub Issue。在仓库内用 `gh` 从 Git 远端识别仓库，不硬编码个人账户。发布需求时创建 Issue，获取任务时读取正文、标签和评论。

- 创建：`gh issue create --title "标题" --body-file -`，多行正文通过标准输入传入。
- 读取：`gh issue view N --json number,title,body,labels,comments`。
- 列表：`gh issue list --state open --json number,title,labels`，按需加 `--label`。
- 评论、标签与关闭：`gh issue comment N --body "说明"`、`gh issue edit N --add-label "标签"` 或 `--remove-label`、`gh issue close N --comment "原因"`。
- 子任务：`gh issue create --parent N` 或 `gh issue edit N --add-sub-issue M`（gh 2.94+）。不支持时在子任务顶部写 `Part of #N`，在父任务列清单。

## Pull requests as a triage surface

**PRs as a request surface: no.**

Issue 和 PR 共用编号。类型不明时先用 `gh pr view N` 确认，若不是 PR 再读 Issue。

## Wayfinding

使用 `/wayfinder` 时，以 `wayfinder:map` 标记总览 Issue，记录笔记、决策和未决问题。子任务用 `wayfinder:research`、`wayfinder:prototype`、`wayfinder:grilling` 或 `wayfinder:task`。

依赖优先用 GitHub 原生阻塞关系：以 `gh api repos/{owner}/{repo}/issues/N --jq .id` 取得阻塞项数据库 ID，再向 `repos/{owner}/{repo}/issues/M/dependencies/blocked_by` POST 整数 `issue_id`。不可用时在正文写 `Blocked by: #N`。

按总览顺序选择未关闭、未分配且无未关闭阻塞项的任务。先用 `gh issue edit M --add-assignee @me` 认领。完成后评论、关闭，并把结论链接补回总览。
