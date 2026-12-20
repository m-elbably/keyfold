<p align="center">
  <img src="./webapp/public/brand-mark.svg" alt="" width="72" height="72" />
</p>

<h1 align="center">Keyfold</h1>

<p align="center">
  运行在 Cloudflare Workers 上、兼容 Bitwarden 的密码管理服务端，自带网页密码库。
</p>

<p align="center">
  <a href="./README.md">English</a> ·
  <a href="./CONTRIBUTING.md">贡献指南</a> ·
  <a href="./SECURITY.md">安全政策</a>
</p>

> **免责声明**
> Keyfold 与 Bitwarden 官方无关，请勿向 Bitwarden 官方反馈 Keyfold 的问题。请定期备份密码库。

---

## 功能

| 功能 | Bitwarden 免费版 | Keyfold | 说明 |
|---|---|---|---|
| 网页密码库 | ✅ | ✅ | 文件夹树浏览器，支持拖放与键盘操作 |
| 嵌套文件夹 | ✅ | ✅ | 使用 `父/子` 命名，与官方客户端一致 |
| 密钥 / 环境变量 | ❌ | ✅ | 隐藏自定义字段，支持 `.env` 导入与复制 |
| TOTP | ❌ | ✅ | 支持 `steam://` |
| PWA / 离线 | ❌ | ✅ | 可安装，离线只读 |
| 通行密钥登录 | ✅ | ✅ | 无密码登录 |
| API 密钥 | ✅ | ✅ | CLI 密钥，可创建与轮换 |
| 两步验证 | ✅ | ✅ | TOTP、YubiKey、通行密钥 |
| 实时推送同步 | ✅ | ✅ | 多设备同步 |
| 附件 / Send | ✅ | ✅ | Cloudflare R2 或 KV |
| 导入 / 导出 | ✅ | ✅ | Bitwarden JSON / CSV / ZIP |
| 云备份中心 | ❌ | ✅ | 定时 WebDAV / S3 增量备份 |
| 多用户 | ✅ | ✅ | 邀请码注册 |
| 组织 / 集合 | ✅ | ❌ | 未实现 |
| SSO / SCIM | ✅ | ❌ | 未实现 |

---

## 通过 Cloudflare 控制台部署

1. 将本仓库推送到你自己的 GitHub 账号。
2. 打开 [Cloudflare Workers & Pages](https://dash.cloudflare.com/?to=/:account/workers-and-pages/create)，选择 **Continue with GitHub**。
3. **构建命令** 填 `npm run build`，**部署命令** 填 `npm run deploy`（使用 KV 存储时填 `npm run deploy:kv`）。
4. 部署完成后打开 Workers 地址。

- 在 **Workers → 设置 → 变量和机密** 中添加 `JWT_SECRET`，类型为 **机密**（运行时变量，而非构建变量），值为至少 32 位的随机字符串。
- 如需隐藏网页密码库，添加文本变量 `HIDE_WEB_VAULT` = `1`。
- Worker 会在首次请求时自动初始化 D1 数据库结构。

> [!NOTE]
> `wrangler.toml` 以 `keyfold` 名称部署，资源为 `keyfold-db` 和 `keyfold-attachments`。如需使用自定义域名，请在 Cloudflare 控制台（Worker → Settings → Domains & Routes）中添加，或在配置中添加 `routes`。

## 命令行部署

```bash
npm install
npx wrangler login
npm run deploy        # R2 存储
npm run deploy:kv     # 或 KV 存储
```

## 本地开发

```bash
npm run dev
npm run dev:demo      # 演示数据，无需后端
```

---

## 许可证

LGPL-3.0，见 [LICENSE](./LICENSE) 与 [NOTICE](./NOTICE)。
