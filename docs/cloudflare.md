# Cloudflare DNS records

Zone: `zmmc.co.uk`. This file lists every DNS record the app depends on, so the
zone can be rebuilt. Fill in the actual values once each service has issued them,
and keep this file current when anything changes.

| Name | Type | Value | Proxy | Purpose |
| --- | --- | --- | --- | --- |
| `app` | As given by Hostinger | Hostinger DNS target for the production web app | Grey cloud until Hostinger SSL is active, then Proxied | Production app |
| `staging` | As given by Hostinger | Hostinger DNS target for the staging web app | Grey cloud until Hostinger SSL is active, then Proxied | Staging app |
| Resend records | TXT / MX / CNAME, exactly as Resend shows | From Resend domain settings | DNS only (grey cloud), always | Email sending: SPF, DKIM, bounce MX |
| `_dmarc` | TXT | `v=DMARC1; p=none; rua=mailto:info@thezeromilesmeatcompany.co.uk` | DNS only | DMARC reporting (only if no DMARC record already exists) |

## Other domains

| Domain | Name | Type | Value | Proxy | Purpose |
| --- | --- | --- | --- | --- | --- |
| `thezeromilesmeatcompany.co.uk` | `book` | As given by Hostinger | Hostinger DNS target for the production web app's extra domain | Grey cloud until Hostinger SSL is active, then Proxied (if the zone is on Cloudflare) | Discovery Day booking site, see `docs/discovery-days.md` |

## Zone settings

- SSL/TLS encryption mode: **Full (strict)** (set after both Hostinger certificates are active).
- **Always Use HTTPS**: on.

## Notes

- Email records (Resend) must never be proxied.
- The app reads the visitor IP from the `CF-Connecting-IP` header (`src/lib/request.ts`).
- If Hostinger SSL renewal fails while records are Proxied, switch the record to DNS only,
  let Hostinger reissue the certificate, then switch back.
