# SEO changes — 17 November 2026

Applied to the website sources in `website/` (built by `scripts/build-website.mjs` and
published to `billforce.in` by `.github/workflows/pages.yml`).

## What changed

| File | Change |
|---|---|
| `website/index.html` | New `<head>`: keyword-led title, shorter description, `robots` directive with `max-image-preview:large`, complete Open Graph and Twitter set, and one JSON-LD `@graph` with `Organization`, `WebSite`, `SoftwareApplication` (free offer, `softwareVersion` from `{{VERSION}}`) and `FAQPage` (all 10 on-page questions). `<html lang="en-IN">`. |
| `website/privacy/index.html` | Self-referencing canonical, Open Graph/Twitter tags, `lang="en-IN"`. |
| `website/download/index.html` | `noindex, follow` — it is a meta-refresh to the `.exe`, not a page. |
| `website/billit/index.html` | `noindex, follow` — it is a meta-refresh to the app subdomain. |
| `website/robots.txt` | New. Allow all, declares the sitemap. |
| `website/sitemap.xml` | New. `/` and `/privacy/` only; the two redirect stubs stay out. |

Measured before → after on the homepage:

- title: 64 → **49** characters, now leads with "Free GST billing software"
- description: 220 → **147** characters (was truncated in results)
- structured data: 0 → **4** schema.org types
- Open Graph tags: 4 → **11**, Twitter tags: 1 → **5**

## Still to do — needs your account or DNS

1. **Enforce HTTPS**: repo → Settings → Pages → tick *Enforce HTTPS*. Today
   `http://billforce.in/` returns a full 200 instead of redirecting, so both protocols
   are crawlable and there is no HSTS.
2. **`www.billforce.in`** has no valid certificate (curl error 60). The record exists but
   points at the apex (`www` CNAME → `billforce.in`), which GitHub does not recognise as
   its own, so no certificate is issued for it. Change the target to `ajfan6t.github.io`
   (GitHub's Pages default domain, no repository name). Apex A/AAAA records are already
   correct. GitHub only adds www to a certificate when www already resolves to GitHub at
   issue time, so re-save the custom domain in Settings → Pages afterwards.

   State on 17 Nov 2026: the CNAME now points at `ajfan6t.github.io` and GitHub already
   redirects `www` → `https://billforce.in`, but the certificate served for `www` is
   GitHub's wildcard `*.github.io`, which does not match, and the site certificate
   (`CN=billforce.in`, issued 13 Nov, before the DNS change) lists only `billforce.in` in
   its SAN. Hence "no secure connection" on www only. Re-saving the custom domain is what
   forces a fresh certificate covering both names.
3. **Search Console / Bing Webmaster Tools**: verify the domain (DNS TXT), submit
   `https://billforce.in/sitemap.xml`, and request indexing for `/`.
4. **`billit.billforce.in`** answers `/robots.txt` with its HTML shell (200 text/html),
   so crawlers get a malformed robots file. Serve a real `robots.txt` returning
   `User-agent: *` / `Disallow: /` from the app, or add `noindex` to the app shell.
5. **`/favicon.ico`** still 404s. Only `icon.svg` and `icon.png` exist; add a real
   `.ico` if you want the belt-and-braces request covered.
6. **Keep `sitemap.xml` `lastmod` current** when page content changes.

## Verification

```bash
npm run build:website
curl -sS -o /dev/null -w "%{http_code}\n" https://billforce.in/robots.txt     # 200
curl -sS -o /dev/null -w "%{http_code}\n" https://billforce.in/sitemap.xml    # 200
curl -sSI https://billforce.in/ | grep -i strict-transport                    # after Enforce HTTPS
curl -sS -o /dev/null -w "%{http_code} %{redirect_url}\n" http://billforce.in/ # 301 -> https
```

The build was checked locally: JSON-LD parses, `{{VERSION}}` is substituted (1.8.1),
`price` is `0 INR`, all 10 FAQ questions present, all 18 local asset references resolve,
and `sitemap.xml` parses as XML with 2 URLs.

Content work — six new keyword-targeted pages — is specified in
[`page-plan.md`](page-plan.md).
