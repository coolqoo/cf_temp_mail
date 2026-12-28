# 个人临时邮箱 (Personal Temp Mail)

基于 Cloudflare 生态系统（**Email Routing**、**Workers**、**D1 Database** 和 **Pages**）构建的全栈通配符临时邮箱系统。

## 功能特性

- **通配符邮箱 (Catch-all)**: 无论用户发送到 `abc@yourdomain.com` 还是 `test-123@yourdomain.com`，都能在你的后台看到。
- **全栈解决方案**:
  - **后端 (Backend)**: 由 Cloudflare Worker 提供邮件接收处理和 REST API。
  - **前端 (Admin UI)**: 基 React 开发的现代化管理后台，部署在 Cloudflare Pages。
- **可选发信**：支持写信、回复和查看发送记录，可按发件地址或域名选择 SMTP、Resend、Cloudflare 或自定义 HTTPS 网关。
- **访问控制**：收件箱和后台使用共享密钥，可为发送接口另设密钥。
- **高效存储**: 邮件结构化存储在 D1 数据库中，为了节省存储空间，目前默认忽略附件。
- **管理功能**: 支持邮件列表分页查询、内容阅读、已读/未读状态切换及永久删除。
- **后台体验**: 打开邮件时只加载详情面板，不重新加载邮件列表，浏览旧邮件时侧栏滚动位置会保持不变。

## 项目结构

```text
.
├── admin/          # 管理后台前端 (React)
├── schema/         # 数据库初始化脚本 (D1 SQL)
├── src/            # 后端 Worker 源代码 (TypeScript)
├── wrangler.toml.example
└── .dev.vars.example
```

## 前期准备

- 拥有一个在 Cloudflare 管理的域名。
- 在该域名下开启 Cloudflare Email Routing 功能。
- 本地安装 Node.js 20+ 环境。

---

## 安装与部署步骤

### 1. 后端 (Cloudflare Worker & D1)

#### 安装依赖
```bash
npm install
```

#### 创建数据库
```bash
npx wrangler d1 create temp_mail
```
请记下命令返回的 `database_id`。

#### 配置文件
复制示例配置文件：
```bash
cp wrangler.toml.example wrangler.toml
```
打开 `wrangler.toml` 文件，将其中的 `YOUR_DATABASE_ID` 替换为你刚才创建的 ID。

#### 初始化数据库表结构
```bash
# 本地开发环境下初始化
npx wrangler d1 execute temp_mail --local --file=./schema/init.sql

# 远程线上环境下初始化
npx wrangler d1 execute temp_mail --remote --file=./schema/init.sql
```

#### 设置 API 密钥
```bash
npx wrangler secret put API_SECRET
```
*请设置一个高强度的密钥，这将作为你登录管理后台的唯一凭证。*

#### 部署后端
```bash
npm run deploy
```

---

### 2. 前端管理后台 (Admin UI)

#### 进入目录并安装依赖
```bash
cd admin
npm install
```

#### 部署至 Cloudflare Pages
```bash
# 执行构建与自动化部署
npm run deploy
```
*首次运行此命令时，请根据 Wrangler 的提示流程创建一个新的 Pages 项目。*

---

### 3. 配置 Cloudflare 邮箱路由

1. 登录 Cloudflare 控制台 -> 点击你的域名 -> 选择 **Email** -> **Email Routing**。
2. 创建一个 **Catch-all address** 路由。
3. 将操作设置为 **Send to Worker**，并选择你刚才部署的 `temp-mail` Worker。

---

## 启用发信

默认只收信。发信通道、发件路由和限流已改为存放在 D1 中，通过管理后台 **设置 → Outbound mail settings** 可视化配置，不再读取旧的 `MAIL_PROVIDER` / `MAIL_CONFIG` 等环境变量。

新建库用 `init.sql` 即可。从 003 升级须先按顺序各执行一次 004、005、006、007；跳过已运行过的迁移，不要重复执行 ALTER TABLE；已运行到 006 的库只需补跑 007。旧邮件和已有记录不删除。

```bash
npx wrangler d1 execute temp_mail --remote --file=./schema/migration_004_outbound.sql
npx wrangler d1 execute temp_mail --remote --file=./schema/migration_005_mail_threads.sql
npx wrangler d1 execute temp_mail --remote --file=./schema/migration_006_mail_settings.sql
npx wrangler d1 execute temp_mail --remote --file=./schema/migration_007_sent_metadata.sql
```

先配置强随机加密主密钥（至少 16 字符，推荐用 `openssl rand -hex 32` 生成），用于将后台填写的 SMTP 密码 / Resend API Key / 自定义网关 Token 以 AES-256-GCM 加密后写入 D1：

```bash
npx wrangler secret put CONFIG_ENCRYPTION_KEY
# 可选：单独配置发信密钥
npx wrangler secret put SEND_SECRET
npm run deploy
```

`SEND_SECRET` 可选。设置后只有该密钥能调用 `POST /api/send`，后台发信时会提示输入；未设置时沿用 `API_SECRET`。管理发信配置（`GET/PUT /api/mail/settings`）和查看收发件箱始终需要 `API_SECRET`。该密钥现在具有修改发信配置的管理员权限，不应交给不可信客户端。

重新发布管理后台后，点击右上角设置按钮 → **Outbound mail settings**，添加渠道（SMTP / Resend / Custom HTTPS / Cloudflare EMAIL）和发件路由并开启开关保存即可。已保存的凭证不会回显到浏览器。同名且同类型的渠道，留空可保留原凭证（包括有意修改 SMTP/HTTPS 目标）；变更渠道名称或类型时需重新输入凭证。请仅使用可信的目标。加密主密钥或 EMAIL 绑定失效时仍可停发，历史发件记录可查看。设置保存须带当前 `updatedAt`，首次为 null，发生并发冲突返回 409，刷新后重新编辑。

[完整配置与接口说明](outbound.md) 包含安全说明、SSRF 限制、迁移步骤与多通道路由。完整地址优先于同域通配规则，子域名需单独配置，未匹配的发件地址会被拒绝。默认每分钟最多提交 10 封。发送记录含正文和收件人，保存在 D1。

发信和发送详情返回本地记录 `id`、渠道回执 `providerId` 和可用时的 RFC `messageId`。例如 Resend 返回的 UUID 是渠道回执，不是邮件头，不能放入 `inReplyTo`；不能确认 RFC ID 时返回 null。外部插件可选传 `fromName`（显示名，不影响路由）、`inReplyTo` 和 `references`（RFC ID 数组）；显式线程头和收件箱 `replyToId` 不可混用。发送记录可用 `GET /api/sent?from=shop%40example.com` 按发件地址精确筛选。

## 常用 API

所有的请求都需要在 Header 中携带以下之一进行认证：
- `Authorization: Bearer <your-secret>`
- `x-api-key: <your-secret>`

### 1. 获取邮件列表
获取收到的邮件列表，支持搜索和分页。

**请求：** `GET /api/emails`

**查询参数：**
| 参数 | 类型 | 必填 | 默认值 | 说明 |
| :--- | :--- | :--- | :--- | :--- |
| `page` | `number` | 否 | `1` | 传统页码（兼容保留；使用 `cursor` 时请省略） |
| `cursor` | `string` | 否 | - | 游标分页令牌（来自上一页 `nextCursor`，避免 `OFFSET` 扫描且默认跳过 `COUNT(*)`） |
| `includeTotal` | `boolean` | 否 | 无 `cursor` 时为 `true`，有 `cursor` 时为 `false` | 传 `0` 可跳过大列表 `COUNT(*)`，节省 D1 读取行数 |
| `pageSize` | `number` | 否 | `20` | 每页数量 (最大 100) |
| `address` | `string` | 否 | - | 按实际信封收件地址精确筛选（忽略大小写），不受显示名或转发影响。 |
| `since` | `string` | 否 | - | 仅查询接收时间严格晚于该时间戳的邮件，例如 `2026-01-01T00:00:00.000Z`。 |
| `to_address` | `string` | 否 | - | 按原有显示 To 头精确筛选，可能含显示名；与 `address` 不同。 |
| `unread` | `boolean` | 否 | `false` | 仅查看未读邮件 (传 `1`, `true`, `yes`, 或 `on`) |

新收件的 `receivedAt` 使用 Worker 接收时间，不信任发件人提供的 Date。历史时间不回填，不要让旧记录的未来日期推进时间水位超过当前时间。增量拉取先取完时间窗口内的分页，再推进时间戳；建议保留短暂重叠，并按本地 `id` 去重，避免同一毫秒的记录丢失。列表和详情均返回 `messageId`、`inReplyTo`（缺失时 null）、`references`（缺失时为空数组）。

**响应示例：**
```json
{
  "page": 1,
  "pageSize": 20,
  "total": 1,
  "totalPages": 1,
  "items": [
    {
      "id": "a1b2c3d4...",
      "address": "test@yourdomain.com",
      "toAddress": "Recipient Name <test@yourdomain.com>",
      "sender": "Sender <sender@example.com>",
      "subject": "Your Verification Code",
      "receivedAt": "2024-03-31T10:00:00.000Z",
      "isRead": false,
      "verificationCode": "123456",
      "verificationLink": "https://example.com/verify?code=123456"
    }
  ]
}
```

---

### 2. 获取邮件详情
获取特定邮件的完整内容（包括正文）。

**请求：** `GET /api/emails/:id`

**响应示例：**
```json
{
  "id": "a1b2c3d4...",
  "address": "test@yourdomain.com",
  "toAddress": "Recipient Name <test@yourdomain.com>",
  "sender": "Sender <sender@example.com>",
  "subject": "Your Verification Code",
  "textBody": "Hello, your code is 123456...",
  "htmlBody": "<html>...</html>",
  "receivedAt": "2024-03-31T10:00:00.000Z",
  "isRead": true,
  "verificationCode": "123456",
  "verificationLink": null
}
```

---

### 3. 设置已读状态
标记邮件为已读或未读。

**请求：** `PATCH /api/emails/:id/status`

**请求体：**
```json
{
  "isRead": true
}
```

**响应示例：**
```json
{
  "id": "a1b2c3d4...",
  "isRead": true
}
```

---

### 4. 删除邮件
从数据库中永久删除特定邮件。

**请求：** `DELETE /api/emails/:id`

**响应：** `204 No Content`

---

**验证码和验证链接**

Worker 在收到邮件时提取并保存验证码（`verificationCode`）和验证链接（`verificationLink`）。列表和详情接口都返回已保存的结果，提取规则更新后只影响新邮件。

验证码提取会分别检查主题、纯文本和 HTML，保留大小写和前导零，合并分组数字。证据不足或最可信的候选值互相冲突时，返回 `null`。即使验证码只包含数字，调用方也应按字符串处理。

## Acknowledgments

特别感谢 [Linux.do](https://linux.do/) 社区的支持与反馈，你们的建议让这个项目变得更好。

Special thanks to the [Linux.do](https://linux.do/) community for your support and feedback.

---

## 许可证

MIT
