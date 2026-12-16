# 生产部署

## 公开源码前

在仓库根目录运行 `npm run release:check`。首次提交前也可以运行。它分别检查 Git 索引和当前工作区内已跟踪或未忽略的文件。遇到清单外的路径、符号链接、数据库特征或常见凭据格式会停止。新增源码目录或资源类型时，请先核对用途，再更新 `scripts/sourceRelease.ts` 的发布清单。

审核并提交后，运行 `npm run release:source`。命令检查当前 HEAD 的文件内容，将该提交的源码写入 `deploy/build/xyzw-source-<提交短编号>.zip`。同名文件不会覆盖。包里不含 Git 历史、未提交改动和本地运行目录。请勿直接压缩工作目录。

上述命令手动运行，不会自动阻止 Git 提交或推送。公开整个仓库还需审核历史提交和其他分支。格式检查无法识别所有凭据，也无法判断截图里是否有账号信息。发布前请复核最终文件，确保使用合成测试数据，生产密钥和备份单独保管。

## 安装与运行

本期使用 Node.js 24、npm 11 和 Nginx。Docker 为后续可选方案，本期不交付 Dockerfile、Compose 或镜像，不依赖 Docker 运行。若日后容器化，保持 SQLite 持久卷和单实例调度，密钥由部署环境注入。

1. 在项目根目录执行 `npm ci`、`npm run build` 和 `npm run test`。部署时保留工作区依赖、各包 dist 和 `apps/api/src/db/migrations`，API 启动会应用迁移。迁移前备份 SQLite。
2. 由进程管理器注入生产环境变量。设置 `NODE_ENV=production`、`HOST=127.0.0.1`、`PORT=3001`、持久化 DB_PATH、HTTPS 白名单 CORS_ORIGINS 和独立密钥。密钥、数据库和日志均放在 Web 根目录之外。通过 `npm -w @xyzw/api start` 启动一个 API 实例。
3. 在已有证书的 HTTPS server 块内 include [nginx/xyzw.conf](nginx/xyzw.conf)，按实际安装目录调整 root。配置 HTTP 到 HTTPS 跳转。测试 `nginx -t` 后重载。20 MiB 请求上限包含 multipart 开销，后端对 BIN 文件另限 16 MiB。
4. 探测 `GET /healthz` 应得到 200 和 data.status。使用已登录浏览器确认 /ws 返回 101、心跳持续，验证穿过代理的 BIN 上传和 SPA 深链接。游戏 WSS 的 ready 表示配置就绪。邮件重置依赖 SMTP_URL 和 SMTP_FROM，需用授权的测试邮箱验收投递。不要记录查询串、Cookie 或请求体。

## H5 同源内嵌

角色卡片和 `/workspace/game/:roleId` 共用身份确认面板。核对角色 ID、区服和分号后勾选确认，点击「启动游戏」在当前工作台内加载本站 `/game/index.html`。工作台负责续期，收起面板或切换工作台路由时游戏继续运行。点击「结束游戏」、退出登录、离开工作台文档或占用失效时结束游戏。

生产 Nginx 在 `/game/` 的 CSP 沙箱中允许 `allow-same-origin`，工作台按来源和 iframe 窗口引用校验启动消息。反向代理如果另加缺少 `allow-same-origin` 的沙箱，浏览器会将游戏来源标为 `null`，启动校验会失败。部署后检查 `/game/index.html` 的实际响应头，并在工作台验证游戏能在当前页启动和收起。

### 项目内的 H5 客户端

仓库中的 `deploy/h5-client/` 存放客户端发布文件。开发服务和生产构建共用 `deploy/h5Dev.ts`、`deploy/h5Dev.html` 生成的工作台入口。无需下载目录、外部挂载或 `h5-client.path`。请勿另放 `apps/web/public/game/`，也不要把账号、BIN 或个人配置放入客户端目录。

- 开发时从项目根目录运行 `npm run dev:web`，使用 localhost 或 127.0.0.1 访问工作台。
- 执行 `npm run build` 后，完整部署 `apps/web/dist/`，包括自动生成的 `game/`。Nginx 的 `/game/` 必须保留缺失文件返回 404 的规则。直接打开游戏入口不会自动获得角色授权。
- 发布前运行 `npm run release:check`。Git 和源码 ZIP 应包含客户端、入口模板和 `deploy/h5Assets.json`。清单逐项记录 SHA-256，构建及发布会校验内容。更新客户端时请审核其来源、分发许可和每个文件，再同步修改清单、布局与测试。切勿直接导入整个下载目录。
- H5 仍依赖游戏服务及其在线资源。随附 Nginx 示例仅对 `/game/` 放行客户端所用的资源域名、游戏连接和动态脚本执行。客户端与工作台同源，远程脚本必须可信。仅在确认有权分发并信任该版本及其资源来源时公开和部署。

### H5 启动排查

从工作台启动时需要当前角色的 H5 运行时授权和已关联的 BIN。微信直连扫码导入时，服务端会在当前用户已上传的未关联 BIN 中核对角色身份与完整区服编号。仅有一个匹配项时自动关联。扫码生成的临时账号数据在导入结束后清除。

工作台桥接脚本先请求启动授权，再加载客户端登录脚本。每个游戏页面使用独立的内存存储。未授权或取件失败时终止启动。可运行 `node --test deploy/h5Dev.test.ts` 验证本地资源和启动入口。场景加载成功只代表引擎就绪。

## 可选上游

联调需要保留账号数据并暂停自动调度时，可在项目根目录执行 `TASK_CRON_ENABLED=false npm run dev:api`。该开关仅作用于本次服务进程，开发与测试默认开启，生产默认关闭。实服验收后显式设置 `TASK_CRON_ENABLED=true` 并重启生产服务。关闭计划时手动操作仍然有效。每个数据库只启动一个 API 实例。

- 游戏连接配置见 `apps/api/.env.example`。只配置地址和主机，禁止在环境地址附带账号信息。调整环境变量后重启 API。生产环境仅启动一个调度器。
- 远程导入默认关闭。IMPORT_ALLOWED_HOSTS 接受逗号分隔的精确域名。仅接入受信任且支持公网 IPv4 的 HTTPS JSON 服务，响应须符合 CreateRoleRequestSchema 去掉 autoTaskEnabled 后的严格结构。
- 微信扫码默认使用内置直连链路（`WECHAT_DIRECT_SCAN=true`，未配置外部授权服务时生效）。服务端直接请求 open.weixin.qq.com、comb-platform.hortorgames.com 和 xxz-xyzw.hortorgames.com 完成二维码、扫码状态、combUser 换取、角色列表与每个角色的 WS token 生成；直连导入不写授权绑定，`/servers` 与 `/switch` 仍依赖外部授权服务。设置 `AUTHORIZED_GAME_ORIGIN` 为受信 HTTPS 源站并单独注入 `AUTHORIZED_GAME_KEY` 后改用外部授权服务，直连不再启用；设置 `WECHAT_DIRECT_SCAN=false` 可关闭直连。两者都不可用时接口返回 503。

配置外部授权服务时，它接收 POST JSON，服务间以 Bearer 鉴权。下表是接入所需的上游协议，公开 API 详见 [接口文档](../docs/api-contract-spec.md)。

| 上游路径 | 请求 | 响应 |
| --- | --- | --- |
| /wechat/qr | 空对象 | handle、qrUrl 和 expiresAt |
| /wechat/status | handle | status 为 pending、approved 或 expired |
| /wechat/roles | 已批准的 handle | items 内含 id、name、server，另含服务端专用 grant |
| /roles/list | grant | 同账号可用角色 items |
| /roles/authorize | grant、ids | 已授权 items，每项含 id 和仅供 API 加密入库的 rawToken |

二维码必须与授权服务同源，无查询参数、片段和用户信息。所有凭据类字段不得写入日志或前端持久化存储。
