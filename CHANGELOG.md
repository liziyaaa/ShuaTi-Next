# ShuaTi-Next 修改记录

每次修改后按 [AGENTS.md 的模板](AGENTS.md#修改记录模板) 在最上方记录。同一日可有多条。记录任务完成时的事实，精确差异见 [提交历史](https://github.com/liziyaaa/ShuaTi-Next/commits/main/)。当前决策与代码入口见 [项目记忆](docs/PROJECT_MEMORY.md)。

## 2026-12-17 · iOS 界面、旧版导入、开放注册和用户概览

- **原因**　精简移动端界面，兼容旧题库，开放校园试用并提供可核对的用户数据。
- **改动**　内置 Framework7 的 iOS 导航样式，按课程分组，移除演示题库。支持旧版 v1/v2 文件，独立选择是否同步。注册改为邮箱或大陆手机号加密码，保留已有用户名登录。新增受权限保护的 `/admin/overview/`，沿用 Django 账号与事件表，无新迁移。离线缓存更新至 003。首轮上线发现 HTTPS 管理表单提交被拒，Caddy 与概览页使用 same-origin 来源策略，保留 CSRF 验证。
- **验证**　设置仓库外的 BANK_FILE 后，Node 导入等 7 项、PostgreSQL 后端 9 项及浏览器集成通过。覆盖 3,596 题逐题比对、两种注册、离线续练、分享、跨设备同步、后台统计和权限。执行 Django check、迁移检查、bash -n 和差异检查。未覆盖 iPhone 真机和校园并发。
- **交接**　已先完成加密备份并检查归档可读性。公网部署 [93b24e0](https://github.com/liziyaaa/ShuaTi-Next/commit/93b24e0c00c38d3c10788d3e6f9aaf3496a84007) 后，/health/ 正常，旧页面检查更新、注册表单、管理员登录、概览和退出后拦截均已验证。回退基线为 330953d。已打开的旧版可从「我的 → 检查更新」切换。注册不验证归属，管理账号通过服务器单独设置。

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
