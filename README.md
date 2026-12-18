# 捞我 LAOWO · ShuaTi-Next

面向校内自测的离线优先刷题应用。前端使用原生 ES Modules、IndexedDB 和 Service Worker，后端使用 Django、DRF 和 PostgreSQL。同域 HTTPS 提供前端、接口和后台。线上不加载 GitHub Pages、Supabase、CDN 或第三方统计脚本。

## 跨设备开发与项目来源

本项目由同一作者在 [ShuaTi](https://github.com/liziyaaa/ShuaTi) 的使用经验上独立重建，主要服务大学生的课程复习和期末自测。保留旧版题库文件导入、移动端交互和离线体验。新版独立维护账号与同步数据，不需要迁移旧站数据库。

| 想了解什么 | 从这里开始 |
| --- | --- |
| 交给 Codex 或其他 Agent 修改 | [AGENTS.md](AGENTS.md) 规定接手、验证和每次修改后的记录流程。 |
| 为什么这样设计、功能在哪改、哪些需求仍待确认 | [项目记忆](docs/PROJECT_MEMORY.md) 提供源码入口和测试对照表。 |
| 上一次改了什么、如何验证、还有什么没做 | [修改记录](CHANGELOG.md) 按任务倒序排列，精确差异看 [Git 历史](https://github.com/liziyaaa/ShuaTi-Next/commits/main/)。 |

换电脑前，将代码和交接记录一并提交并推送到同一分支。另一台电脑打开该分支的仓库根目录即可接手。未推送的修改、聊天记录、浏览器题库和本地环境不随仓库自动同步。

## 第一次使用

1. 首页可直接导入已有题库，或下载 [Excel 模板](frontend/template.xlsx)，从第二行开始填写。未内置示例题库。
2. 通过「导入题库」选择文件。可选工作表、课程、章节和标签。核对异常行及重复项后再确认。
3. 展开课程，点击章节。练习可选顺序、随机、未做、错题、收藏，支持自动反馈、手动提交或模拟考试。模拟考试交卷后在「我的 → 考试记录」查看试卷。练习与考试的中断位置保存在本机。
4. iPhone 用 Safari 共享菜单添加到主屏幕，安卓用 Chrome 安装，Windows 用 Edge 安装。请先在实际使用的窗口中打开并保存题库，确认可离线后再断网。清除站点数据或换设备前，请确认全部需要的题库已同步并在另一设备核对。
5. 访客无需账号。注册后自主勾选要复制和同步的题库。访客原件仍留在当前设备。使用自己的设备，避免在公用电脑上留存私有题库。

## 文件约定

| 文件 | 解析规则 |
| --- | --- |
| .xlsx | A 题干、B 答案、C 解析，D 到 J 依次对应 A 到 G。支持学习通脚本的「任选」无表头工作表。选项可留空位。请先将公式粘贴为值。 |
| 选择与判断 | 多选写 AC 或 A、C。判断可写正确、错误、√、×、Y、N、TRUE、FALSE。 |
| 填空 | 可将答案放在题干花括号中并留空 B 列，或在题干用 ____ 标记、在 B 列填写答案，多空用竖线分隔。易混淆的公式需人工确认。 |
| 旧版 JSON | 通过「导入题库」选择 v1 或 v2 备份或错题收藏导出，只取题库和题目，重新编号，忽略账号、权限和学习状态。首次导入旧 JSON 默认保留重复题，可取消勾选。 |
| 新版 JSON | 已移除完整导出。已有文件仍可在访客模式从「我的 → 恢复新版备份」替换访客资料和回收站。备份含答案、学习记录与可能的分享码，请私下保管。 |

用户端从首页添加到主屏幕，使用橙色挥手鸭。管理端从 `/admin/overview/` 添加，使用蓝色盾牌鸭，需要联网和管理员权限。旧窗口请在交卷后从「我的 → 检查更新」加载新版。若桌面仍显示旧图标，先备份本机题库与进度，再尝试重新添加，勿清除站点数据。

## 账号与分享

- 点击「登录 → 注册新账号」，使用邮箱或中国大陆手机号和密码直接注册。支持 +86 和 0086，邮箱按小写处理。前后端均检查格式，数据库拒绝重复账号。前台只接受邮箱或手机号登录，管理员仍可在独立后台使用管理员账号。没有短信、邮件验证码及自助找回，不能把账号当作已验证的联系方式。「我的」点击头像或用户名可编辑资料。显示名允许重复，默认显示「捞我同学」。可选六种头像或上传照片，设备居中裁成 128 像素方形，服务端只接收缩略图。
- 访客资料仅在设备上保存。登录后可选择复制并同步。已登录时导入或保存新分享默认勾选云备份，可取消。旧的本机题库需在「我的 → 同步与本机题库」选择并立即同步。同步页面显示上次成功时间或失败原因，断网重连后自动重试，未完成的练习和考试快照仅在本机。本地未开启同步的记录不会出现在后台。
- 使用独立管理员账号访问网站的 `/admin/overview/`。查看用户总数、今日新增、近 7 天登录或上传的用户和累计答题。搜索账号或显示名，在「操作」内启停普通账号。超级管理员可授予或撤销直接公开的权限。管理员可在同一界面切换到「题库审核」，查看章节、审核或下架。概览要求员工身份和 auth.view_user、study.view_event 权限，统计范围排除管理账号。统计数据来自客户端已同步的练习、考试事件，包括重复作答。
- 在「题库」或「刷题」展开课程，点「管理课程」改名，包含归档和被搜索隐藏的章节。已拆开的课程可以选「合并到其他课程」，确认后保留目标名称、全部章节和原进度。同名章节不会自动去重。删除整门课程包含归档章节，会结束本机相关作答。用「我的 → 回收站」按课程恢复章节和已提交记录，原分享不受影响。单章右侧「…」可编辑章节名和标签，或用「移动章节」调整归属。课程改名只同步已开启同步的章节。已发布内容要在「我的分享」手动发布新版。
- 在「题库」或「刷题」展开科目后点「分享整门课」，包含该科目全部未归档章节，搜索筛选不会漏章。也可从章节菜单选「分享本章」，或用「题库 → … → 分享课程」打包多门课。确认后才上传题目、答案、解析、课程和标签。分享与个人进度同步相互独立，访客可凭码、链接或二维码保存到本机。
- 在「发现」点本人公开题库右侧的「管理」，或从「我的 → 我的分享」选择任一有效分享。点「删除分享」并确认后，仅该条分享终止，广场条目消失，相关题库码和链接失效。原题库、学习记录和已保存的副本保留。仅凭码时使用 12 位码，任何拿到码的人都能访问和转发。公开后增加 6 位短码，原码继续可用。分享面板此时展示公开短码。线上复制链接和二维码统一使用 https://laowo.online/ ，旧 IP 入口可继续使用。撤回公开使短码失效。设为私有或换码都会让旧链接失效。私有状态可重新开启凭码访问。
- 普通账号可申请公开。管理员从 `/admin/overview/` 进入「题库审核」，展开章节核对题目后通过、驳回或下架。已公开的普通用户题库发新版后需重新审核，期间暂停展示和短码访问，凭原 12 位码可获取新版。通过后恢复短码。持有 `study.publish_bank` 权限的发布者和具有 `study.change_share` 权限的管理员可直接上架。管理账号在服务器交互运行 `shuati-manage createsuperuser` 建立，无预设密码。
- 已分享的章节范围固定。请在保有原章节的设备发布新版。增加或移除章节时，重新选择课程生成独立分享。单次不超过 200 章、总计 10000 题和 4.8 MB，每章仍限 5000 题。普通账号滚动 24 小时内最多上传 30 个版本。
- 「发现 → 题库广场」按公开题库的课程、章节、标签或公开短码搜索。支持中文简称和空格分词。列表只显示课程名，另列公开昵称和最近一次内容发布的北京时间日期。12 位访问码走「题库码」入口。「检查共享更新」按整个分享更新，先提示变化，再经用户确认写入。更新覆盖本机题目编辑，答案变更的题重练，其他进度和进行中的考试快照保留。换码后用新码重新打开即可关联已有副本。
- 增量同步按用户保存带 UUID 的操作，服务端逐账号串行提交，客户端按游标拉取。删除保留标记，近同时修改同一题库时另存冲突副本。答题按事件去重，收藏和掌握状态按服务端接收顺序生效。同步不是远程擦除，当前事件日志会保留历史版本。

## 本地开发

首次在新电脑上运行以下命令。已有工作副本时，先按 [接手指引](AGENTS.md) 检查分支和本地修改。

```bash
git clone https://github.com/liziyaaa/ShuaTi-Next.git
cd ShuaTi-Next
```

使用 Python 3.10–3.13 和 Node.js 22 以上。前端无需构建。默认开发环境使用 SQLite，重启开发进程会重置临时签名密钥，需重新登录。生产模式要求传入密钥和站点主机并使用 PostgreSQL。**迁移前检查环境**，设置了 `PGDATABASE` 时即使在开发模式也会使用 PostgreSQL。本地 SQLite 开发请在没有设置 `SHUATI_PROD` 和 `PGDATABASE` 的终端中进行。

macOS 或 Linux 在仓库根目录执行以下命令。

```bash
python3 -m venv .venv
source .venv/bin/activate
python -m pip install -r requirements.txt
python backend/manage.py migrate
python backend/manage.py runserver 127.0.0.1:8108 --noreload
```

Windows PowerShell 可直接使用虚拟环境内的 Python，无需修改脚本执行策略。

```powershell
py -3.12 -m venv .venv
.\.venv\Scripts\python.exe -m pip install -r requirements.txt
.\.venv\Scripts\python.exe backend\manage.py migrate
.\.venv\Scripts\python.exe backend\manage.py runserver 127.0.0.1:8108 --noreload
```

示例使用 Python 3.12，可换成已安装的受支持版本。本机地址为 http://127.0.0.1:8108/ 。更新前端资源时同步递增 `frontend/sw.js` 的缓存版本号。

## 验证

在仓库根目录执行。另开终端时需再次激活项目虚拟环境，Windows 未激活时将下方的 `python` 替换为 `.\.venv\Scripts\python.exe`。

```bash
node --test tests/*.test.js
python backend/manage.py test study
python -m pip install playwright openpyxl
python -m playwright install chromium
python tests/browser.py
```

浏览器测试要求另一个进程在本机 8108 端口运行上面的开发服务。设置 ORIGINAL 为原版模板路径可测试说明行过滤。设置 TEST_PUBLISHER 和 TEST_PASSWORD 为隔离测试库中的超级用户凭据可额外测试跨设备重连、访客隔离、分享和更新。设置 BANK_FILE 为本地旧版 JSON 备份的绝对路径，可验证逐题一致性、注册、同步和管理页。备份不要提交到 Git。不要对线上库运行测试。tests/workload.py 需要 BANK_FILE 中有至少一章包含 50 道有效题，且仅接受名称以 shuati_bench_ 开头、已迁移的空白 PostgreSQL 库。其耗时覆盖 Django 请求处理和数据库，不代表公网延迟或并发容量。

## 部署与运行

适用独立的 Ubuntu 22.04 x86_64 主机，使用固定公网 IPv4，开放网站 TCP 80 和 443。请先确认端口及系统服务名可用。所有步骤都在自己管理的主机执行。公网 IP 和密钥均由部署时传入或生成。可在保留 IP 入口的同时启用一个域名。两者使用独立证书，指向同一后端。

1. 安装 PostgreSQL、python3-venv、git、curl、cron、age 和 ca-certificates。将官方 Caddy 2.11 可执行文件安装到 /opt/shuati-caddy。在 /opt/shuati-acme 下建立独立虚拟环境，安装 Certbot 5.4 或更高兼容版本。
2. 设置 HOST 为公网 IPv4。在空闲的 80 端口临时提供 /var/www/shuati-acme 目录。用 Certbot 申请短期 IP 证书，在终端核对并接受 CA 条款。
3. 核对已审核的代码提交后，从项目根目录执行部署。安装脚本从该提交导出独立版本到 /opt/shuati/releases，切换 current 软链接。数据库通过本机 peer 认证，不在应用里保存数据库密码。

```bash
install -d -m755 /var/www/shuati-acme
systemd-run --unit=shuati-verify -p User=nobody -p AmbientCapabilities=CAP_NET_BIND_SERVICE /usr/bin/python3 -m http.server 80 --directory /var/www/shuati-acme
/opt/shuati-acme/bin/certbot certonly --preferred-profile shortlived --webroot -w /var/www/shuati-acme --ip-address "$HOST"
bash deploy/install.sh "$HOST"
systemctl status shuati shuati-web postgresql cron
curl -fsS "https://$HOST/health/"
```

首次安装后需由服务器管理员创建后台账号。后续部署保留原密钥、数据库和备份。服务端代理仅开放 80/443，Gunicorn 绑定回环地址 8050。证书每 6 小时检查一次，更新后重启 Web 服务。排错查看 `journalctl -u shuati -u shuati-web` 与 Certbot 日志。升级需审查新提交和迁移。回滚前先核对数据库是否向后兼容，可将 current 软链接切回保留的版本并重启两个服务。

### 给已有 IP 站点增加域名

先将 `HOST` 设置为原公网 IPv4，`DOMAIN` 设置为小写域名。核对域名控制台中的原记录，根域使用 `@` 的 A 记录指向该 IPv4。仅在没有其他站点冲突时添加，保留邮件等其他记录。确认无错误的 AAAA 记录且公开解析生效。原站 80 端口已提供证书验证目录。使用同一台主机和已核对的提交，在切换前检查备份成功。

```bash
shuati-backup
/opt/shuati-acme/bin/certbot certonly --webroot -w /var/www/shuati-acme --cert-name "$DOMAIN" -d "$DOMAIN"
bash deploy/install.sh "$HOST" "$DOMAIN"
```

安装脚本在切换前校验证书、Caddy 配置和 Django 设置，切换后分别检查两个入口的 `/health/`。后续只传 IP 会保留已启用的域名。需要回到单 IP 时显式传空的第二参数。域名保存在服务器的 `/etc/shuati/web.env`，由 Web、API 和续期脚本共用，现有账号密钥不变。

两个地址不会互相强制跳转。切换地址后需重新登录，只有已同步的数据能随账号恢复。访客和未同步的本机数据仍在原地址。在原地址将需要的题库同步至账号，再到新地址登录核对。请勿清除原站数据。

### 个人资料与搜索升级

执行 `study.0003_profile_search` 新增个人资料及当前题库版本的搜索字段。旧数据按需显示默认头像和用户名。登录标识及同步记录保持不变。回退到上一版服务时保留新增表和列，反向迁移会删除自定义资料。当前前端缓存为 008。底栏、弹窗和图标调整均无需迁移数据库。

### 题库分享升级

先备份，再执行迁移 `study.0002_sharing`。它为旧分享补充稳定 ID 和公开短码，保留原码、所有版本及学习事件。旧广场曾展示长码，这类题库首次退出公开时也会换掉长码。普通账号的上传次数按版本创建时间计算，历史版本回填为迁移时间。上线后让旧客户端在交卷后通过「我的 → 检查更新」加载新版本，旧前端无法识别多章包和短码。

不要单独切回不支持权限判断的旧服务。反向迁移会丢失分享 ID、短码、审核和换码记录，且旧代码无法处理组合题库。优先保留数据库向前修复，确需回退时先停止写入、备份现状，在独立库恢复升级前备份并核对增量。

## 备份与试用边界

去掉导出入口可减少直接复制。离线题库仍保存在设备上，不能作为付费访问控制。未来收费前要在服务端校验授权和转分享权限。

每天按服务器时区 03:15 导出 PostgreSQL 并用 age 加密，在 /var/backups/shuati 保留约 14 日。可手动运行 `shuati-backup`。恢复演练请创建独立空库，使用下列命令，核对表结构、题库和账号。不要直接覆盖在线数据库。

```bash
age -d -i /etc/shuati/backup.key "$BACKUP" | runuser -u shuati -- pg_restore --exit-on-error --no-owner -d "$EMPTY_DB"
```

备份和密钥仍在同台服务器，需要另行安排可信的异地备份并分开保管密钥。平台已开放注册且未验证联系方式，管理后台应限制访问来源。现有单机容量未做全校规模验证。大题库和长时间历史记录会增加本地写入成本。正式推广前需完成真机安装、校园网络和集中同步验证，明确内容授权、个人信息处理、数据留存与删除、部署地域和适用的运营要求。

界面使用设计包中的捞我配色、六幅本地 WebP 插画、图标和 PWA 素材。`ios.css` 内置 Framework7 9.4.0 的 iOS 26 玻璃导航和分段控件样式，许可见 [FRAMEWORK7-LICENSE.txt](frontend/FRAMEWORK7-LICENSE.txt)。其他线性图标来自 Lucide，许可见 [LUCIDE-LICENSE.txt](frontend/LUCIDE-LICENSE.txt)。保留原有五种可选主题。旧站、旧账号和 Supabase 均不参与此项目的运行。

二维码在设备上生成，分享链接不传给第三方。使用 Kazuhiko Arase 的 [qrcode-generator](https://github.com/kazuhikoarase/qrcode-generator) ESM 源文件 `js/dist/qrcode.mjs`，本地为 [qrcode.js](frontend/qrcode.js)，Git blob `444522524987df3a4e37c2a5150dc5c8a052bd44`，许可见 [QRCODE-LICENSE.txt](frontend/QRCODE-LICENSE.txt)。
