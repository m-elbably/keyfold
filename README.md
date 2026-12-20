<p align="center">
  <img src="./webapp/public/brand-mark.svg" alt="" width="72" height="72" />
</p>

<h1 align="center">Keyfold</h1>

<p align="center">
  A Bitwarden-compatible password manager server on Cloudflare Workers, with its own web vault.
</p>

<p align="center">
  <a href="./README_ZH.md">中文</a> ·
  <a href="./CONTRIBUTING.md">Contributing</a> ·
  <a href="./SECURITY.md">Security</a>
</p>

> **Disclaimer**
> Keyfold is not affiliated with Bitwarden. Do not report Keyfold issues to the Bitwarden team. Back up your vault regularly.

---

## Features

| Feature | Bitwarden Free | Keyfold | Notes |
|---|---|---|---|
| Web vault | ✅ | ✅ | Folder tree explorer with drag and drop and keyboard navigation |
| Nested folders | ✅ | ✅ | `Parent/Child` names, the same convention as official clients |
| Secrets / env vars | ❌ | ✅ | Hidden custom fields with `.env` import and copy |
| TOTP | ❌ | ✅ | Includes `steam://` |
| PWA / offline | ❌ | ✅ | Installable, read-only offline |
| Passkey login | ✅ | ✅ | Passwordless sign-in |
| API keys | ✅ | ✅ | CLI keys; create and rotate |
| Login 2FA | ✅ | ✅ | TOTP, YubiKey, passkey |
| 2FA recovery codes | ✅ | ✅ | One-time codes |
| Real-time push sync | ✅ | ✅ | Across devices |
| Attachments / Send | ✅ | ✅ | Cloudflare R2 or KV |
| Import / export | ✅ | ✅ | Bitwarden JSON / CSV / ZIP |
| Cloud backup center | ❌ | ✅ | Scheduled WebDAV / S3 incrementals |
| Device management | ✅ | ✅ | Remove devices; trust controls |
| Login requests | ✅ | ✅ | Cross-device approval |
| Multi-user | ✅ | ✅ | Invite-code registration |
| Domain rules | ✅ | ✅ | Equivalent domains, global exclusions |
| Organizations / collections | ✅ | ❌ | Not implemented |
| SSO / SCIM | ✅ | ❌ | Not implemented |

Tested with the Bitwarden Windows and Linux desktop apps, mobile apps and browser extension. macOS desktop is not fully verified.

---

## Deploy from the Cloudflare dashboard

1. Push this repository to your own GitHub account.
2. Open [Cloudflare Workers & Pages](https://dash.cloudflare.com/?to=/:account/workers-and-pages/create) and choose **Continue with GitHub**.
3. Set the **build command** to `npm run build` and the **deploy command** to `npm run deploy` (`npm run deploy:kv` for KV storage).
4. Open the Workers URL when the deployment finishes.

- Add `JWT_SECRET` as a **Secret** (runtime, not a build variable) under **Workers → Settings → Variables and Secrets**: a random string of at least 32 characters.
- To use a custom domain, add it in the Worker's settings.
- To hide the web vault, add a text variable `HIDE_WEB_VAULT` = `1`. Server pages and static assets then return 404, while the endpoints Bitwarden clients use keep working.
- The Worker creates the D1 schema on its first request; no manual SQL is needed.

> [!TIP]
> | Storage | Card required | Max attachment / Send file | Free tier |
> |---|---|---|---|
> | R2 (default) | Yes | 100 MB (adjustable) | 10 GB |
> | KV | No | 25 MiB | 1 GB |

> [!NOTE]
> `wrangler.toml` keeps the resource names `nodewarden`, `nodewarden-db` and `nodewarden-attachments` so that existing deployments keep their data. For a fresh deployment you may rename them before the first deploy.

## Deploy from the command line

```bash
npm install
npx wrangler login
npm run deploy        # R2 storage
npm run deploy:kv     # or KV storage
```

## Develop

```bash
npm run dev           # Worker + web vault
npm run dev:demo      # web vault with demo data, no backend
npm run build
```

## FAQ

- **Registration asks for an invite code again after I redeployed.**
  Redeploying keeps the D1 database and KV namespace, so existing users and invite settings remain. Delete those resources too to start from scratch.

- **I set `JWT_SECRET` but the page says it is missing.**
  It must be a runtime variable or Secret, not a build variable.

---

## License

LGPL-3.0. See [LICENSE](./LICENSE) and [NOTICE](./NOTICE).

## Credits

- [Bitwarden](https://bitwarden.com/): original design and clients
- [Vaultwarden](https://github.com/dani-garcia/vaultwarden): server implementation reference
- [Cloudflare Workers](https://workers.cloudflare.com/): serverless platform
