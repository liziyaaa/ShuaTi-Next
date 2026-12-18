# ShuaTi-Next 项目记忆

给第一次打开仓库的人。这里保存跨会话仍有用的决定、原因、实现入口与待确认事项。操作命令见 [README](../README.md)，每次修改见 [CHANGELOG](../CHANGELOG.md)，工作约定见 [AGENTS](../AGENTS.md)。

## 当前状态

**2026-12-18 · 捞我 LAOWO 双 HTTPS 入口已上线 b7b8371，缓存 010。新增回收站、云备份重试和广场署名。支持整课改名、合并和上传者在广场管理分享。用户端使用橙色挥手鸭，管理端使用蓝色盾牌鸭，保留移动端底栏、资料对齐和弹窗焦点修复。** 代码版本见修改记录和提交历史，部署版本需独立核实。

| 范围 | 当前功能 | 后续方向和核实点 |
| --- | --- | --- |
| 学习 | 访客练习、整课改名与合并、单章编辑与移动、错题收藏、模拟考试与续练、旧备份导入、回收站、PWA 离线缓存 | 保持无账号可练习。真机检查安装、断网重开和升级续练。 |
| 导入 | Excel、旧版 v1/v2、错题与收藏 JSON、新版完整备份。已逐题核对旧版 v1，文件顺序和题目顺序分开处理。 | 首次导入旧 JSON 默认保留重复题，避免跨章节去重丢题。仍需区分新版备份 format 字段。 |
| 账号 | 前台仅邮箱或大陆手机号加密码。头像和可重名的显示名存放在 Profile。管理概览直接支持审核、下架、账号启停与授予免审。 | 只校验格式，不验证归属。没有自助找回，不得据此授予权限或重置密码。 |
| 分享与同步 | 单章、整课或多课共用 Share 和 Edition。注册可凭码分享，普通账号上广场须审核，访客可保存和手动更新 | 共享内容与个人答题记录始终分开。注册权限、发布权限和后台权限分别判断。 |
| 界面 | 捞我 LAOWO。Framework7 9.4.0 的 iOS 26 导航和分段样式，橙色主操作、蓝色选中状态、六组插画、桌面课程网格。 | 默认主题使用品牌色。移动主导航和答题栏独立于 `#page-scroll`，切页或切题时重置内容滚动。弹窗先聚焦标题，Tab 保留可见焦点。保留其他主题、减少动态效果和手动更新流程。 |
| 运行 | 原 IP 与根域名并存，两个 HTTPS 入口共用 API 和数据库，证书分别续期 | 线上实际提交需另行核实。升级已有站点前先验证完整加密备份。仅列出归档目录会在大文件上触发管道提前关闭，不能替代完整读取。 |

上表右栏记录需求和待核实事项，不自动触发开发或部署。接手具体任务时，把已核实完成的事项移入现状，留存影响后续决策的原因。

## 来源与长期选择

- **前身**是同一作者的 [ShuaTi / 我爱刷题 Pro](https://github.com/liziyaaa/ShuaTi)。旧版使用 GitHub Pages 和 Supabase。这个仓库独立重建，GitHub 用于代码协作，网站运行不依赖旧服务。保留旧站，旧账号和旧数据库不批量迁入。此决定不适用于清空新版已产生的数据。
- **用户**主要是准备期末考试的大学生。先服务自己、同学和校内学生，后续视使用情况扩展到更多学校。现阶段免费，保持权限可扩展，不预先加入付费流程。
- **使用场景**是从 Excel 或分享链接快速开始练习，课间、教室断网也能继续。初次联网后需在实际使用的窗口保存题库。更换站点来源可能导致本机存储无法沿用，切换前提醒完成同步、核对数据。
- **视觉与交互**按《刷题-网站搭建-捞我UI交接》和配套设计包实现。使用实际 DOM、原事件和实际数据。只有存在本机未结束的练习或考试时才出现续练卡。交卷前不能展示答案或正误。结果图按本轮情况选择，计分题为零显示破折号。插画不占用题干空间，不将演示内容放入产品。
- **站点入口**保留原 IP，不把原地址强制重定向到域名。应用 ID、存储键和备份格式不随品牌变化。浏览器的本机题库、会话和离线缓存按来源分开，迁移方式见 README。域名和 IP 均由部署参数传入，禁止放宽为任意 Host 或跨站登录。
- **来源核对**可查旧版 [Excel 模板](https://github.com/liziyaaa/ShuaTi/blob/main/expert_script/导题模板.xlsx)、[学习通导出脚本](https://github.com/liziyaaa/ShuaTi/blob/main/expert_script/chaoxing-source-export.user.js) 和 [旧版导入及备份实现](https://github.com/liziyaaa/ShuaTi/blob/main/wo-ai-shuati-pro/app.js)。这些是格式参考。图标许可见 [Lucide 许可](../frontend/LUCIDE-LICENSE.txt)。

## 改功能从哪里开始

| 任务 | 先读 | 关联位置 |
| --- | --- | --- |
| 导航、页面、对话框、答题体验 | [app.js](../frontend/app.js) 的 `render`、`click`、`start`、`record` | [页面结构](../frontend/index.html)、[样式](../frontend/app.css)、[主题](../frontend/themes.css) |
| Excel、JSON 和题型 | [xlsx.js](../frontend/xlsx.js) 的 `sheets`、[import.js](../frontend/import.js) 的 `readFile`、`parseRow`、`legacy` | `app.js` 的 `preview`、[模板生成脚本](../tests/template.py)、[导入测试](../tests/import.test.js) |
| 本机保存、判题、冲突和备份 | [data.js](../frontend/data.js) 的 `persist`、`materialize`、`correct`、`validateBackup` | `app.js` 的 `save`、`rebuild`、`backup` |
| 登录、同步、分享 | `app.js` 的 `auth`、`sync`、`share` 与 `data.js` 的 `call` | [路由](../backend/config/urls.py)、[接口与校验](../backend/study/api.py)、[数据模型](../backend/study/models.py)、[后台](../backend/study/admin.py) |
| 账号格式与用户数据 | [客户端校验](../frontend/account.js)、[服务端校验](../backend/study/accounts.py)、[数据概览](../backend/study/dashboard.py) | [管理页](../backend/study/templates/admin/overview.html)，仅限授权员工。仅统计非员工账号，活跃指登录或上传。 |
| 桌面安装、缓存、更新 | [用户端](../frontend/manifest.webmanifest) 保留 ID `/`，橙色挥手鸭。[管理端](../frontend/admin.webmanifest) 使用 `/admin/` 和蓝色盾牌鸭，启动至管理概览。 | [后台共用图标](../backend/study/templates/admin/app_icons.html) 覆盖登录页、概览、Django 管理界面。[离线缓存](../frontend/sw.js) 仅包含前台资源。 |
| 环境、数据库、发布 | [设置](../backend/config/settings.py)、[依赖](../requirements.txt) | [部署](../deploy/install.sh)、[备份](../deploy/backup.sh)、[续期](../deploy/renew.sh) |

## 容易改错的地方

1. **旧题库导入。** A 列题干、B 列答案、C 列解析、D 至 J 列对应 A 至 G。保留选项空位。学习通导出可能没有表头，填空答案可能在题干花括号里且 B 列为空。先识别这种情况再判缺答案。不能过滤所有含“说明”的题。答案冲突应提示，不能向答题者提前显示答案。
2. **导入与恢复。** 旧 JSON 只提取题目和题库元数据，重新分配 ID。新版完整备份由 `format: "shuati-next"`、版本和事件结构识别，走访客恢复入口。只看版本号会误判。遇到未知结构先检查脱敏字段和导出来源。
3. **本机和跨设备。** IndexedDB 的 `profiles` 按账号隔离，访客有单独记录。写入时校验修订号，避免多标签页覆盖。已同步事件和待同步事件经 `materialize` 重建视图。改账号标识时要考虑旧本地键和未同步记录。
4. **重放与冲突。** 客户端只上传勾选题库的变更。服务端按用户和操作 UUID 去重，按游标返回事件。旧 delete 标记阻止旧事件复活题库。新 trash 布尔事件控制可恢复删除，保留归档状态和历史。旧客户端无法展示回收站，请更新应用。已移除完整导出，访客原件不自动上传，已登录用户导入和保存新分享默认勾选备份，失败时延迟重试，冲突编辑保留副本。课程按名称分组，改名和合并用 `saveDetails` 在同一次本机事务内对全部成员写入原格式修订，保留章节 ID、归档和学习记录。同步仍按章节选择，已发布版本单独更新。共享更新由接收者确认，变更答案需要重练，进行中的考试保留原题快照。
5. **运行环境。** 前端无需打包。开发时 Django 同时提供页面与接口。即使未开启生产模式，设置了 `PGDATABASE` 也会切到 PostgreSQL。生产由 Caddy 提供静态资源并反代至 Gunicorn。部署脚本导出 Git HEAD，未提交的本地修改不会进入发布包。获授权核实部署时可检查 `readlink -f /opt/shuati/current` 对应的版本和 `/health/`。健康检查本身无法证明运行的是哪个提交。同域表单需保留 same-origin 来源策略，部署后单独核对 HTTPS 管理登录及退出，避免代理覆盖导致 CSRF 403。

6. **分享与审核。** `Share.share_id` 为稳定标识，`members` 绑定原章节集合。单章仍保留原 Edition 内容格式，多章用 `banks` 数组和按分享派生的成员 ID。`data.js` 的 `importPlan` 先按分享与章节匹配。旧码在本机按迁移 0002 的相同方法匹配。长码和广场短码只是访问入口。广场通过 `mine` 标出本人条目，`uploader` 取资料昵称，`date` 按当前 Edition 创建时间转北京时间，旧单章标题取原课程字段。展示与版本校验相互独立。删除分享按 `shareId` 校验所有权和版本，沿用 `revoke` 终止访问，历史版本留存。禁止在公开响应中透露长码、原章节 ID、账号或进度。
7. **权限与失效。** `publish` 身份字段表示可直接上架。`listed` 只控制广场和短码，`private` 关闭所有外部读取，`review` 标记待审与驳回。普通账号发公开新版时先下架再复审，旧短码暂挂。管理页审核前锁行复核时间戳。换码或撤回的码留在 `RetiredCode` 防复用。迁移、限额和回退注意事项见 README。

8. **资料与检索。** `Profile.nickname` 仅展示，不可用作登录标识或本机分区键。管理员通过单独入口登录。头像只保存预设标识或固定大小的 RGBA 像素。广场仅检索公开且有效的版本，搜索元数据只取课程、章节与标签。整课分享入口位于展开后的课程卡片，始终选取全部未归档章节。生产链接统一使用站点域名。

## 验证对照表

在仓库根目录运行，环境准备和浏览器测试前置条件见 [README](../README.md)。按实际影响选择，记录通过、失败、跳过及原因。

| 改动 | 检查 |
| --- | --- |
| 纯文档 | 检查相对链接、文件名和命令，运行 `git diff --check`，暂存后再运行 `git diff --cached --check`。 |
| 题库、导入、判题或事件 | `node --test tests/*.test.js`。改表格解析时再跑浏览器导入，并用授权的私有文件本地复核。 |
| 后端、权限或同步 | `python backend/manage.py check`、`python backend/manage.py test study`。改模型再运行 `python backend/manage.py makemigrations --check --dry-run` 并在隔离库验证迁移。 |
| 界面、跨端或离线 | 本地服务启动后运行 `python tests/browser.py`。检查手机宽度、离线重开、交卷前后、待同步重试和账号切换。核对脚本是否启用了可选测试，避免误报覆盖范围。 |
| 部署脚本 | 对改动的 shell 文件执行 `bash -n`。生产升级需先明确授权范围、目标提交、备份与回退路径。不要用线上数据库跑测试或压测。 |

### 在另一台机器接手

首次使用按 README 克隆和准备环境。已有工作副本先确认所在分支和未提交改动。在干净的 main 上可用 `git pull --ff-only origin main` 更新。若有分叉，先比对两侧提交。工作保存在其他分支时，应切换到共享的任务分支后再继续。

可直接给其他 Agent 的开场指令：

> 请先读仓库根目录 AGENTS.md、docs/PROJECT_MEMORY.md、CHANGELOG.md 最新记录和 README.md，核对当前分支、未提交改动与最近提交。完成本次需求后运行相关验证，同步更新项目记忆与变更记录，并说明提交、推送、部署状态。本次需求是……
