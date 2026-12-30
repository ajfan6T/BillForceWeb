# BILLFORCE — page plan

> **December 2026:** the website was redesigned as a single 3D page at the owner's request, with less text.
> The landing pages below now redirect to the home page. They are kept in git history (merge 3da067b) if
> they are wanted again.

Six pages to build, in order. Each one gets its own URL, its own title and
description, and one clear intent. Do not merge them into the homepage; that is
what is failing today.

Rules for every page

- Title ≤ 60 characters, ending with `· BILLFORCE` once the keyword is placed.
- Meta description 145–155 characters, written to earn the click, not to please
  a keyword counter.
- One `<h1>` that matches the target query closely.
- 600–1200 words of real product detail, using the existing screenshots with
  specific alt text (that pattern already works on the homepage).
- A visible FAQ with 4–6 questions, plus matching `FAQPage` JSON-LD.
- One `SoftwareApplication` + `BreadcrumbList` block, `lastmod` in the sitemap.
- Download CTA above the fold and again at the end.
- Internal links: to `/` and to two sibling pages, with descriptive anchors.

---

## 1. `/free-gst-billing-software/` — **built 18 Nov 2026**

Live at `website/free-gst-billing-software/index.html`, in the sitemap with
`priority 0.9`, and linked from the homepage footer. Sibling links point at the
homepage's `#tour`, `#features` and `#mac-linux` sections until pages 2 and 3
exist, so nothing 404s in the meantime.

**Intent:** the head query. Shops looking for a free alternative to paid tools.

- **Title:** `Free GST Billing Software for Indian Shops · BILLFORCE`
- **Description:** `Free, unlimited GST billing for Indian shops, cafés and wholesalers. CGST, SGST, IGST, HSN summary and GST reports on Windows — no subscription.`
- **H1:** Free GST billing software for Indian shops
- **Outline:**
  1. What you get for ₹0 (and what "free" means here — no invoice cap, no trial)
  2. GST the way a counter needs it — CGST/SGST/IGST, inclusive vs exclusive,
     HSN summary, composition scheme
  3. The GST reports your CA asks for — GST summary, sales register, purchase
     register, "Pay GST"
  4. Free vs paid compared — a short, honest table (invoices, offline, users,
     support) naming Vyapar, myBillBook, Zoho and Petpooja without disparaging
     them
  5. Set up in three steps
  6. FAQ
- **Why it can rank:** the ranking listicles all treat "free" as a footnote or
  a trap. You are genuinely free with no cap — that is the actual answer to the
  query, and you can prove it with the pricing page.

## 2. `/offline-billing-software/`

**Intent:** shops with unreliable internet; the strongest differentiator you own.

- **Title:** `Offline Billing Software for Windows (No Internet) · BILLFORCE`
- **Description:** `Bill, print and keep stock and accounts with no internet at all. BILLFORCE runs fully offline on Windows and keeps your data on your own PC.`
- **H1:** Billing software that works with no internet
- **Outline:** what "offline" actually covers (billing, stock, accounts,
  printing, backups); the tier-2/tier-3 connectivity reality; what happens when
  the power goes (data location, automatic backups, restore); offline vs cloud
  trade-offs stated fairly; how to share data across counters when you need to
  (LAN server edition, `billit` online); FAQ.
- **Internal links:** `/free-gst-billing-software/`, `/billing-software-for-cafes/`

## 3. `/billing-software-for-cafes/`

**Intent:** restaurant and café owners. High commercial value, and your own
screenshots are literally a café (Diet Factory).

- **Title:** `Café and Restaurant Billing Software for Windows · BILLFORCE`
- **Description:** `Café billing software with a menu, recipes and costing, 58/80 mm receipt printing, UPI QR on the bill and bills sent on WhatsApp. Free on Windows.`
- **H1:** Billing software for cafés and small restaurants
- **Outline:** table-side speed (keyboard, regulars' usual items); menu with
  recipes and costing; KOT-free single-counter flow; UPI QR for the amount due;
  WhatsApp bills with your logo; daily sales insights and top items; what it
  does *not* do (aggregator integrations, table reservations) — being honest
  here earns trust and long dwell time.
- **Also build:** `/billing-software-for-kirana-stores/` with the same structure
  for grocery: barcode, low-stock alerts, credit/udhaar customers, wholesaler
  purchases.

## 4. `/compare/vyapar-alternative/`

**Intent:** people already searching for a named competitor. Highest-converting
traffic on the list.

- **Title:** `Free Vyapar Alternative for Windows Shops · BILLFORCE`
- **Description:** `Looking for a free alternative to Vyapar? Compare offline billing, GST reports, WhatsApp bills and pricing side by side, then decide.`
- **H1:** A free alternative to Vyapar
- **Outline:** a feature and price table with the competitor's *published* price
  and a date stamp; where they are better (mobile apps, ecosystem, support);
  where you are better (permanently free, offline data ownership, double-entry
  accounts); who should not switch; migration steps from an exported item and
  customer list.
- **Legal care:** use the trademark only to describe the comparison, never in
  the logo, and state that you are not affiliated.
- **Repeat for:** `/compare/mybillbook-alternative/`, `/compare/zoho-invoice-alternative/`
  only once this one earns traffic.

## 5. `/gst-invoice-format/`

**Intent:** top-of-funnel informational. Enormous volume, and the reader is
exactly your buyer.

- **Title:** `GST Invoice Format for Small Businesses (Free) · BILLFORCE`
- **Description:** `The fields a GST invoice must carry, a sample tax invoice, and a free way to generate compliant numbered bills on Windows or your phone.`
- **H1:** GST invoice format, with a sample bill
- **Outline:** the mandatory field list (supplier GSTIN, invoice number series,
  date, HSN/SAC, taxable value, CGST/SGST or IGST split, place of supply,
  signature); a real sample invoice image; tax-inclusive vs exclusive; when
  e-invoicing and e-way bills apply; common mistakes that get invoices
  rejected; **download a free Excel/PDF template** in exchange for nothing —
  it is the best link magnet on the site.
- **This is the page that earns backlinks.** Nothing else on the site will.

## 6. `/download/`

**Intent:** branded and navigational ("billforce download", "billforce app").

- **Title:** `Download BILLFORCE for Windows (Free) · BILLFORCE`
- **Description:** `Download the free BILLFORCE Windows app, see the version and what changed, and install it without an administrator account.`
- **H1:** Download BILLFORCE for Windows
- **Outline:** the current version and its date; the Windows 10/11 64-bit
  requirement; the SmartScreen warning explained ("More info → Run anyway") —
  this removes the biggest install blocker; system requirements; release notes
  (mirror the GitHub releases in HTML so they are indexable); Mac/Linux server
  edition link.
- **Why:** right now every download link points at `github.com`, so you hand
  that traffic and its page authority to GitHub.
- **Note:** `/download/` today is a `noindex` meta-refresh to the `.exe`. Turning it
  into this page means removing that `noindex` and adding the URL to the sitemap.

---

## 90-day order of work

| Week | Work |
|---|---|
| 1 | **Done 17 Nov 2026** (see `changes.md`): robots, sitemap, JSON-LD, metadata, `lang="en-IN"`, privacy canonical, `noindex` on the redirect stubs. **Remaining:** Enforce HTTPS in Settings → Pages, `www` DNS, Search Console + Bing verification, resubmit `/` |
| 2 | `noindex`/robots on the `billit` app (separate deployment), then start the section below |
| 3–4 | `/download/` and `/free-gst-billing-software/`; add both to the sitemap and internal nav |
| 5–6 | `/offline-billing-software/` and `/billing-software-for-cafes/` |
| 7–8 | `/gst-invoice-format/` with the free template; start outreach to Indian small-business blogs and CA sites for links |
| 9–10 | G2 / Capterra / SoftwareSuggest / GetApp listings, Product Hunt launch, YouTube demo |
| 11–12 | Review Search Console queries; rewrite titles and descriptions on pages with impressions but no clicks; build `/compare/vyapar-alternative/` |

Track weekly in Search Console: indexed pages, impressions, clicks, average
position for the six target queries above. Do not judge anything in the first
three weeks — new pages take that long to be crawled and evaluated.
