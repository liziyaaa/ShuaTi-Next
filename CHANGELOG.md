# ShuaTi-Next 修改记录

每次修改后按 [AGENTS.md 的模板](AGENTS.md#修改记录模板) 在最上方记录。同一日可有多条。记录任务完成时的事实，精确差异见 [提交历史](https://github.com/liziyaaa/ShuaTi-Next/commits/main/)。当前决策与代码入口见 [项目记忆](docs/PROJECT_MEMORY.md)。

## 2026-12-17 · 补齐跨设备开发交接

- **原因**：换到其他电脑或新 Agent 后，需要直接从仓库了解项目来源、当前实现和后续要求。
- **改动**：新增根目录 AGENTS.md、docs/PROJECT_MEMORY.md 和本记录。README.md 新增交接入口、克隆命令、Windows 本地运行步骤和数据库环境提示。仅修改文档，无数据迁移。
- **验证**：核对基准提交的 47 个文件和前四次提交。使用 Node.js 24 运行 `node --test tests/*.test.js`，4 项通过。检查 Markdown 链接、代码入口和差异格式。未运行 Django、浏览器、Windows 真机或生产测试。
- **交接**：本次无需部署。接手产品改动前请比对远端最新账号流程、旧版导题支持和界面状态，把已完成的需求更新到项目记忆。

## 2026-12-17 · 交接规范建立前的历史

根据 Git 提交回填。下表仅说明各提交包含的内容，不推断历史测试结果或实际部署状态。

| 提交 | 主要改动 |
| --- | --- |
| [330953d](https://github.com/liziyaaa/ShuaTi-Next/commit/330953d543324b62ad0da93373e33c8fd9df920b) | 提供可离线下载的 Excel 模板，完善导入与备份校验，增加分享更新、同步重试和恢复测试。 |
| [184d687](https://github.com/liziyaaa/ShuaTi-Next/commit/184d6873b41bd150d6218a79693e133835c2c226) | 加入离线 PWA、Excel 和旧版 JSON 导入、练习与考试恢复、账号同步、部署与备份脚本。 |
| [c71391e](https://github.com/liziyaaa/ShuaTi-Next/commit/c71391e7a90cc661d219dd4d4d81d9c6c603db7e) | 建立 Django 后端、邀请注册、同步事件、版本化分享、数据库迁移和接口测试。 |
| [ebed4a5](https://github.com/liziyaaa/ShuaTi-Next/commit/ebed4a5605ba60a1cab39c599a7c2a323dda154d) | 初始化独立仓库，排除本机数据、环境与部署凭据。 |
