<div align="center">
  <img src="apps/web/public/icon-192.png" alt="XYZW Logo" width="76" height="76" />
  <h1>XYZW 控制台（XYZW Web Workbench）</h1>
  <p>基于 React 19 + Fastify 5 + Drizzle ORM + Zod v4 构建的全栈 TypeScript 游戏工作台与自动化管理平台</p>

  <p>
    <img src="https://img.shields.io/badge/Version-3.0.0-2563EB?style=flat-square" alt="Version 3.0.0" />
    <img src="https://img.shields.io/badge/Node.js-24_LTS-339933?style=flat-square&logo=nodedotjs&logoColor=white" alt="Node.js 24" />
    <img src="https://img.shields.io/badge/TypeScript-5.9_Strict-3178C6?style=flat-square&logo=typescript&logoColor=white" alt="TypeScript 5.9" />
    <img src="https://img.shields.io/badge/Monorepo-npm_Workspaces-CB3837?style=flat-square&logo=npm&logoColor=white" alt="npm Workspaces" />
    <a href="LICENSE"><img src="https://img.shields.io/badge/License-MITNC--1.0-DC2626?style=flat-square" alt="License: MITNC-1.0" /></a>
  </p>
</div>

---

## 简介

**XYZW 控制台** 是面向多角色管理、自动化任务编排与游戏战术协同设计的全栈 TypeScript Monorepo 项目。前后端通过 `@xyzw/contracts` 共享唯一的 Zod v4 数据契约，游戏二进制协议（BON / LZ4 / WebSocket）完整收口于服务端独立包 `@xyzw/protocol`，在保持前端轻量化与强类型约束的同时，默认提供全链路加密与零信任会话防护。

### 核心特性

- **加密角色凭证与 BIN 仓库**：集中托管多区服角色，支持微信扫码直连导入、外部授权接入、BIN 数据包上传与解析、拖拽排序及脱敏快照备份恢复，敏感凭证采用 AES-256-GCM 密文存储。
- **精细化任务配置与 Cron 调度**：内置 10 大业务分类与 155 项角色任务开关，支持多角色配置差异对比、批量同步、逐角色消耗授权与配置分享；后端基于 `node-cron` 实现防重入定时队列，并通过 WebSocket 实时推送执行日志。
- **游戏战术中心与 H5 同源工作区**：聚合日常进度总览、战报拆解与月度分析、云端阵容助手、推关/营地策略与盐场态势；核对角色信息后可在工作台内直接启动同源 H5 游戏窗口并自动续期占用。
- **默认安全基线与管理后台**：全站默认采用 Argon2 密码哈希、HttpOnly Cookie + CSRF 双重校验、敏感接口限流、TOTP 二次验证（MFA）与多端会话吊销；内置管理后台支持账号、邀请码/激活码、维护模式、反馈工单与共享资源中心管理。

---

## 技术栈

### 前端应用 (`@xyzw/web`)

<p>
  <img src="https://img.shields.io/badge/React-19-20232A?style=flat-square&logo=react&logoColor=61DAFB" alt="React 19" />
  <img src="https://img.shields.io/badge/TypeScript-5.9-3178C6?style=flat-square&logo=typescript&logoColor=white" alt="TypeScript" />
  <img src="https://img.shields.io/badge/Vite-7-646CFF?style=flat-square&logo=vite&logoColor=white" alt="Vite 7" />
  <img src="https://img.shields.io/badge/Tailwind_CSS-v4-06B6D4?style=flat-square&logo=tailwindcss&logoColor=white" alt="Tailwind CSS v4" />
  <img src="https://img.shields.io/badge/React_Router-v7-CA4245?style=flat-square&logo=reactrouter&logoColor=white" alt="React Router v7" />
  <img src="https://img.shields.io/badge/TanStack_Query-v5-FF4154?style=flat-square&logo=reactquery&logoColor=white" alt="TanStack Query v5" />
  <img src="https://img.shields.io/badge/Zustand-v5-443E38?style=flat-square" alt="Zustand v5" />
  <img src="https://img.shields.io/badge/Radix_UI-Primitives-161618?style=flat-square&logo=radixui&logoColor=white" alt="Radix UI" />
  <img src="https://img.shields.io/badge/Lucide-Icons-F56565?style=flat-square&logo=lucide&logoColor=white" alt="Lucide Icons" />
</p>

### 后端服务与数据层 (`@xyzw/api`)

<p>
  <img src="https://img.shields.io/badge/Node.js-24_LTS-339933?style=flat-square&logo=nodedotjs&logoColor=white" alt="Node.js 24" />
  <img src="https://img.shields.io/badge/Fastify-5-000000?style=flat-square&logo=fastify&logoColor=white" alt="Fastify 5" />
  <img src="https://img.shields.io/badge/Drizzle_ORM-0.45-C5F74F?style=flat-square&logo=drizzle&logoColor=black" alt="Drizzle ORM" />
  <img src="https://img.shields.io/badge/SQLite-better--sqlite3-003B57?style=flat-square&logo=sqlite&logoColor=white" alt="SQLite" />
  <img src="https://img.shields.io/badge/Zod-v4-3E67B1?style=flat-square&logo=zod&logoColor=white" alt="Zod v4" />
  <img src="https://img.shields.io/badge/OpenAPI-3.1_Swagger-85EA2D?style=flat-square&logo=swagger&logoColor=black" alt="OpenAPI 3.1" />
  <img src="https://img.shields.io/badge/Pino-Logger-687634?style=flat-square" alt="Pino" />
  <img src="https://img.shields.io/badge/Sharp-0.35-99CC00?style=flat-square&logo=sharp&logoColor=black" alt="Sharp" />
  <img src="https://img.shields.io/badge/node--cron-v4-D97706?style=flat-square" alt="node-cron" />
</p>

### 协议、安全与部署 (`@xyzw/protocol` · `@xyzw/contracts` · `deploy`)

<p>
  <img src="https://img.shields.io/badge/WebSocket-ws-0EA5E9?style=flat-square" alt="WebSocket" />
  <img src="https://img.shields.io/badge/Protocol-BON_%2B_LZ4-F59E0B?style=flat-square" alt="BON + LZ4" />
  <img src="https://img.shields.io/badge/Auth-Argon2_%2B_TOTP_MFA-10B981?style=flat-square" alt="Argon2 + TOTP MFA" />
  <img src="https://img.shields.io/badge/Crypto-AES--256--GCM-0284C7?style=flat-square" alt="AES-256-GCM" />
  <img src="https://img.shields.io/badge/Proxy-Nginx-009639?style=flat-square&logo=nginx&logoColor=white" alt="Nginx" />
</p>

---

## 目录结构

```text
xyzw/
├── apps/
│   ├── web/                # @xyzw/web — React 19 + Vite + Tailwind CSS v4 前端工作台
│   └── api/                # @xyzw/api — Fastify 5 + Drizzle ORM + Zod v4 后端服务
├── packages/
│   ├── contracts/          # @xyzw/contracts — 前后端共享 Zod Schema、错误码与 WS 契约
│   ├── protocol/           # @xyzw/protocol — 服务端独立游戏协议包（BON / LZ4 / WS）
│   └── shared/             # @xyzw/shared — 跨端纯 TypeScript 工具与协议抽象接口
├── deploy/                 # 生产部署指南、Nginx 配置示例与内置 H5 客户端入口
└── scripts/                # 结构校验、源码发布校验与共享资源离线工具
```

---

## 安装方法

### 环境要求

- **Node.js**：`>= 24.0.0 < 25.0.0`（项目锁定的参考版本见 `.node-version`：`24.16.0`）
- **npm**：`>= 11`（本项目使用 npm Workspaces，请勿混用 `pnpm` 或 `yarn`）
- **编译环境**：后端依赖 `better-sqlite3`、`@node-rs/argon2`、`sharp` 等原生扩展，如本地无预编译产物，需具备基础 C/C++ 编译工具链

### 1. 克隆仓库并安装依赖

```bash
git clone https://github.com/wingera/xyzw-new.git
cd xyzw-new
npm ci
```

### 2. 编译工作区共享包

首次启动前需先编译 `@xyzw/shared`、`@xyzw/contracts`、`@xyzw/protocol` 等工作区包，直接执行全量构建即可：

```bash
npm run build
```

### 3. 配置后端环境变量

复制示例配置文件为 `apps/api/.env`：

```bash
cp apps/api/.env.example apps/api/.env
```

编辑 `apps/api/.env`，将示例中的 4 个密钥占位符替换为**互不相同的高熵随机值**（API 启动时会通过 Zod 严格校验，未替换占位值或密钥重复将直接中止启动）。可使用以下命令生成 32 字节随机十六进制密钥（运行 4 次分别填入）：

```bash
node -e 'console.log(require("node:crypto").randomBytes(32).toString("hex"))'
```

核心环境变量说明：

| 变量名 | 必填 | 说明 |
| --- | --- | --- |
| `HOST` / `PORT` | 否 | 监听地址与端口，默认 `127.0.0.1` / `3001` |
| `DB_PATH` | 否 | SQLite 数据库文件路径，默认 `./data/xyzw.sqlite`（启动时自动创建目录并执行 Drizzle 迁移） |
| `CORS_ORIGINS` | 是 | 允许跨域访问的前端 Origin 白名单（逗号分隔，生产环境强制 `https://`） |
| `JWT_ACCESS_SECRET` | 是 | 访问令牌签名密钥（至少 32 字符，不可复用） |
| `JWT_REFRESH_SECRET` | 是 | 刷新令牌签名密钥（至少 32 字符，不可复用） |
| `CSRF_SECRET` | 是 | CSRF 令牌签名密钥（至少 32 字符，不可复用） |
| `TOKEN_ENCRYPTION_KEY` | 是 | 角色凭证与 BIN 文件加密主密钥（64 位十六进制或 44 位 Base64，不可复用） |
| `WECHAT_DIRECT_SCAN` | 否 | 是否启用内置微信扫码直连导入，默认 `true` |
| `TASK_CRON_ENABLED` | 否 | 是否启用定时任务调度器（开发默认 `true`，生产默认 `false`） |
| `GAME_WS_ENDPOINT` / `GAME_WS_ALLOWED_HOSTS` | 否 | 游戏服 WSS 连接地址及允许的主机白名单，移除后可禁用游戏直连 |
| `SMTP_URL` / `SMTP_FROM` | 否 | 邮件重置密码所需的 SMTPS 连接与发件人地址（需成对配置） |
| `GAME_ASSETS_ROOT` | 否 | 可选的 H5 共享静态资源根目录（须为 Web 根目录外的绝对路径） |

> 请勿提交或泄露 `apps/api/.env`、数据库文件与任何密钥原文。

### 4. 启动开发服务

在两个终端中分别启动后端与前端：

```bash
# 终端 1：启动后端 API（默认 http://127.0.0.1:3001）
npm run dev:api

# 终端 2：启动前端工作台（默认 http://localhost:5173，自动代理 /api 与 /ws）
npm run dev:web
```

联调阶段如需保留数据并临时关闭定时任务调度，可运行：

```bash
TASK_CRON_ENABLED=false npm run dev:api
```

---

## 使用说明

### 本地访问入口

- **前端工作台**：`http://localhost:5173`
- **系统健康检查**：`http://127.0.0.1:3001/api/v1/system/health`
- **OpenAPI 3.1 契约文档（仅非生产环境）**：`http://127.0.0.1:3001/api/v1/openapi.json`

### 工作台基本流程

1. **账号注册与安全加固**：访问 `/register` 注册账号并登录，在 `/workspace/account` 可开启 TOTP 二次验证（MFA）、查看安全日志或一键吊销其他设备会话。
2. **角色接入与 BIN 管理**（`/workspace/tokens`）：通过微信扫码直连导入或上传 BIN 文件关联角色，支持快捷查看状态、调整排序以及导出/恢复脱敏配置备份。
3. **角色任务设置**（`/workspace/settings/:roleId`）：针对单个或多个角色配置 155 项任务参数、对比差异并批量同步，支持导出分享码供其他角色快速导入。
4. **后台自动化编排**（`/workspace/task-control`）：配置定时任务策略、启用或暂停调度模板，并通过 WebSocket 实时追踪各角色的任务执行记录。
5. **游戏战术中心与 H5 窗口**（`/workspace/game`）：查看日常进度、战报拆解、阵容方案与盐场态势；核对角色身份后，可直接在工作台内打开同源 H5 游戏窗口（切换工作台页面时保持运行与自动续期）。

### 常用命令

| 命令 | 用途 |
| --- | --- |
| `npm run dev:api` | 启动后端开发服务（支持文件热重载与自动加载 `.env`） |
| `npm run dev:web` | 启动前端 Vite 开发服务器（含内置 H5 开发入口与 API/WS 代理） |
| `npm run build` | 按依赖顺序编译全部共享包与前后端生产产物 |
| `npm run typecheck` | 全仓严格 TypeScript 类型检查 |
| `npm run test` | 运行根目录脚本测试、部署测试及各子工作区单元测试 |
| `npm run check:structure` | 校验目录边界、文件体量与反腐化工程约束 |
| `npm run release:check` | 发布前检查源码清单、H5 资源完整性及敏感凭据泄露风险 |
| `npm run release:source` | 将当前 `HEAD` 打包为纯净源码归档至 `deploy/build/` |
| `npm run clean` | 清理所有应用与子包的 `dist` 构建产物 |
| `npm -w @xyzw/api run db:generate` | 根据 Drizzle Schema 生成新的 SQL 迁移文件 |
| `npm -w @xyzw/api run db:migrate` | 手动执行数据库迁移（API 启动时也会自动应用） |

### 生产部署

生产环境采用 **Node.js 24 + Nginx** 方案：

1. 在仓库根目录执行 `npm ci && npm run build && npm run test`。
2. 备份现有 SQLite 数据库，并通过进程管理器注入生产环境变量（`NODE_ENV=production`、HTTPS 域名 `CORS_ORIGINS`、持久化 `DB_PATH` 及独立密钥），以单实例运行 `npm -w @xyzw/api start`。
3. 部署前端静态构建产物 `apps/web/dist/`（包含自动生成的 `game/` 目录），并在 HTTPS 站点中参考引入 [deploy/nginx/xyzw.conf](deploy/nginx/xyzw.conf)。

完整的上线检查、H5 内嵌策略、可选外部授权上游及共享资源中心配置请参阅 [deploy/README.md](deploy/README.md)。

---

## 许可证

本项目基于 [MIT + NO CLAUDE License (MITNC-1.0)](LICENSE)（`LicenseRef-MITNC-1.0`，参见 [the-shop/mitnc](https://github.com/the-shop/mitnc)）发布。
