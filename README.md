<div align="center">
  <img src="public/billforce-logo-wordmark.svg" alt="Billforce ERP Logo" width="420" />
  <br /><br />

[![React](https://img.shields.io/badge/React-19.x-61dafb.svg?logo=react&logoColor=black)](https://react.dev/)
[![TypeScript](https://img.shields.io/badge/TypeScript-7.x-3178c6.svg?logo=typescript&logoColor=white)](https://www.typescriptlang.org/)
[![Vite](https://img.shields.io/badge/Vite-8.x-646cff.svg?logo=vite&logoColor=white)](https://vitejs.dev/)
[![SQLite](https://img.shields.io/badge/SQLite-per--business-003b57.svg?logo=sqlite&logoColor=white)](https://www.sqlite.org/)
[![Supabase](https://img.shields.io/badge/Supabase-optional_copy-3ecf8e.svg?logo=supabase&logoColor=white)](https://supabase.com/)

An ERP and point of sale (POS) for shops, restaurants and wholesalers: billing, purchases, stock, double-entry accounts, GST, payroll and reports. Use it as a **Windows app** (data on your PC), on a **server** (many businesses, each with its own database) or **in the browser**.

**[⬇ Download for Windows (Billforce-Setup.exe)](https://github.com/ajfan6T/billforce-releases/releases/latest/download/Billforce-Setup.exe)** · [Website](https://billforce.in/)

</div>

---

## Features

### Sales
- **Fast billing (POS)** with keyboard shortcuts (`F2` new bill, `F9` save & print, `F10` save, `Alt+W` save & WhatsApp), cash / UPI / bank / credit and split payments, dynamic UPI QR on receipts.
- **A4 invoices** for any bill (bill page → *A4 invoice*, or *Invoice* / `Alt+I` on the billing screen): logo and business details, the customer's address and GSTIN, HSN and GST per line, amount in words, payment received, advance adjusted and balance due, bank details, UPI QR, terms and signature. Download as **PDF** or **PNG**, or print on A4. Bank details and terms: Settings → A4 invoice.
- **Bills on WhatsApp**: "Save & WhatsApp" (or WhatsApp on a saved bill) opens the customer's chat (wa.me) with a short message typed in and the bill as a JPG picture copied, ready to paste (Ctrl+V) and send. The number on the bill is used; it is asked only when the bill has none. On a phone the picture is saved to Downloads to attach.
- **Your logo on bills**: add the business logo next to the business name (Settings → Business) and choose what the top of the bill shows: logo and name, logo only (when the logo already carries the name) or name only. Used on bills, quotations, credit notes and receipts.
- **Quotations (estimates)**: price a job for a customer, print it, and turn it into a bill in one click. Totals use the same calculation as bills, so the bill matches the quote.
- **Sales returns & credit notes**, customer receipts, outstanding and statements.

### Purchases
- **Purchase orders**: order from a supplier; when the goods arrive, "Goods received: enter bill" fills the purchase bill from the order.
- **Purchase bills** with GST input tax credit, freight / other charges, part payments.
- **Purchase returns (debit notes)**: send goods back against a purchase bill. The amount is taken off what you owe the supplier (or recorded as a refund), the input tax credit claimed is given back, and the goods leave stock.
- Supplier payments, payables and ageing.

### Stock & menu
- Stock levels, item ledger, counts & adjustments, opening stock, moving average cost, low-stock alerts.
- Restaurant menu with recipes, sub-recipes (marination, gravy …), ingredient brands and pack sizes mapped to one ingredient, packaging per dish (always / parcel / dine-in) and per order, Dine-in / Parcel billing (`Alt+O`), automatic stock deduction of ingredients, sub-recipes and packaging, menu costing and a packaging-used report.
- Subscriptions: meal / juice / chicken passes of any length with days off, menus planned meal by meal (same every week, or day by day over the whole pass), sold on a normal bill, with each customer's meals tracked (served, skipped, remaining), payments due and a daily kitchen list.

### Accounts & GST
- Double-entry ledger: cash book, bank & UPI book, day book, journals, expenses, capital & drawings, loans, transfers, year-end closing.
- **Partners** (Accounts → Partners) for a partnership business: each partner has their own capital and drawings account. Record what each one invests, expenses they pay from their own pocket (Expenses → "A partner paid this"), and what they take out; see every partner's balance and statement. At year-end closing the profit is shared by their profit-sharing ratio, and the balance sheet shows each partner's capital.
- Profit & loss, balance sheet, trial balance, cash flow, receivables / payables ageing.
- GST: CGST / SGST / IGST, composition scheme, GST summary (including debit notes), sales & purchase registers, HSN summary, "Pay GST" with legal set-off order.

### People & control
- Employees, attendance, salary and advances.
- Owner / manager / cashier roles with editable permissions, full activity log and document history.

### Data
- **Automatic backups** every day, week or month (or off), after your data changes; choose how many to keep. Back up any time with one click.
- **Windows app**: backups are saved in `Documents\BILLFORCE Backups` or a folder you choose (pen drive, external disk, OneDrive / Google Drive folder). If that folder is not available, the backup is saved in BILLFORCE's own folder instead.
- **Server**: backups are kept on the server per business and downloaded to your computer with one click. **Restore** from a `.bfbackup` file (a safety copy is kept first).
- Reports export to Excel, CSV and PDF (the Windows app saves real PDF files; in a browser use the print window's "Save as PDF").
- Optional one-way copy of a business's data to its own Supabase project (Settings → Supabase Cloud Sync).
- **Reset data** (Settings → Backup & recovery, owner only, with the owner's password): start again with empty books. Either delete every transaction and keep your items, menu, customers, suppliers and employees, or delete everything. Settings, logins and the chart of accounts are always kept, and a safety backup is made first.

---

## Windows app (no technical setup)

1. Download **[Billforce-Setup.exe](https://github.com/ajfan6T/billforce-releases/releases/latest/download/Billforce-Setup.exe)** (from the [Releases page](https://github.com/ajfan6T/billforce-releases/releases/latest)).
2. Double-click it. BILLFORCE installs for your Windows user (no administrator needed), opens, and adds a desktop and Start menu shortcut.
3. Choose **Register Business** and keep the recovery code it shows you.

The installer is not code-signed yet: if Windows shows *"Windows protected your PC"*, click **More info → Run anyway**.

| What | Where |
| :--- | :--- |
| Your data (one database per business) | `%APPDATA%\BILLFORCE\data` (kept when BILLFORCE is updated; when uninstalling you choose whether to delete it) |
| Backups | `Documents\BILLFORCE Backups\<business>`, or the folder chosen in Settings → Backup & recovery |
| Log file (for support) | `%APPDATA%\BILLFORCE\logs\billforce.log` (also under Help in the menu bar: press `Alt`) |

- **Backup interval**: Settings → Backup & recovery → *Automatic backup* on/off and *How often*: every day, every week or every month.
- **Receipt printer**: Settings → Receipt & printer → *Receipt printer*: bills then print straight to it, without the print window.
- **Update**: download the new `Billforce-Setup.exe` and run it; data and backups stay.
- **Move to another PC**: *Back up now*, copy the `.bfbackup` file, install Billforce on the new PC, register any business name, then *Restore from a backup*.
- **Uninstall**: Windows Settings → Apps → BILLFORCE → Uninstall. BILLFORCE asks whether to delete all its data too (No keeps it for a later reinstall), and then whether to delete the backups in `Documents\BILLFORCE Backups`. A silent uninstall keeps everything unless asked: `"Uninstall BILLFORCE.exe" /S --delete-app-data --delete-backups`.

The installer is built and tested on Windows by `.github/workflows/desktop.yml` (it installs it, runs the app's self-check, and uninstalls it, keeping and then deleting the data) and published on the Releases page when the version in `package.json` changes on `main` (a published release is never replaced). To build it yourself on Windows: `npm ci && npm run dist:win` → `release/Billforce-Setup.exe`.

---

## Server (web) edition

Requirements: **Node.js 22.13 or newer** (Billforce uses the built-in `node:sqlite`). Runs on Windows, macOS and Linux.

```bash
npm install
npm run dev          # http://localhost:3000 (Vite + API, live reload)
```

To only run it (no development tools, no Windows-app download): `npm ci --omit=dev && npm run build && npm start`.

Open the app, choose **Register Business**, and keep the recovery code it shows you.

Production:

```bash
npm run build
npm start            # serves dist/ and the API on $PORT (default 3000)
```

### Settings (environment variables)

| Variable | Default | Meaning |
| :--- | :--- | :--- |
| `PORT` | `3000` | HTTP port. |
| `BILLFORCE_DATA_DIR` | `./data` | Where every business's database, logins and backups are stored. **Back this folder up / put it on a persistent disk.** |
| `BILLFORCE_REGISTRATION` | `open` | Set to `closed` to stop new businesses registering (existing ones can still sign in). |
| `TRUST_PROXY` | _(unset)_ | Set to `1` behind a load balancer / Cloud Run so sign-in rate limits see real client addresses. |
| `BILLFORCE_MAX_UPLOAD_MB` | `200` | Largest backup file that can be uploaded for a restore. |
| `BILLFORCE_REGISTRATION_CONTACT` | `required` | New businesses must give a mobile number and an email address. `optional` makes them optional. |
| `BILLFORCE_ADMIN_PASSWORD` | _(unset)_ | Turns on the server's admin login at `/#/admin` (8 characters or more): every business with its owner's contact details and usage; backup, reset the owner's password, turn off / on, remove (a copy is kept in `<data>/deleted`). |
| `BILLFORCE_ADMIN_USER` | `admin` | Username of the admin login. |

### Docker

```bash
docker build -t billforce .
docker run -p 3000:3000 -v billforce-data:/app/data billforce
```

The image stores data in `/app/data` (a volume). On platforms with a temporary disk (e.g. Cloud Run) mount a persistent volume there and run a **single instance**: each business is a SQLite file on that server.

### Browser edition (not published)

The same app can also run **entirely in the browser**, with no server: the Billforce engine runs in the page (SQLite compiled to WebAssembly) and the data is saved in the browser (IndexedDB). It is no longer published on GitHub Pages (the website is; see below), but you can host it yourself:

- Build it: `npm run build:pages` → `dist-pages/` (any static host works).
- Data stays on **that browser and device**. Download a backup regularly (Settings → Backup & recovery); restore it on another computer or after clearing the browser.
- One tab at a time: a second tab of the same browser is refused so changes are never overwritten.
- Backups move freely between the browser edition and the server edition.

For several computers sharing the same live data, run the server edition (above).

### Website and downloads

**https://billforce.in/** is the BILLFORCE website: one page with an interactive 3D claw machine (grab a cube to see a feature), online and offline billing, the features, the price (free) and how to start, with the **Bill online** and **Download for Windows** buttons. Short download link: **https://billforce.in/download/**.

- Source: `website/` (plain HTML, CSS and JavaScript, no framework). `npm run build:website` → `dist-website/` (fills in the shared parts, the version and the logo).
- Pages: the home page and the privacy policy (both in `sitemap.xml`), the 404 page, and short redirects that keep old links working (`billit/`, `download/`, `install/` and the old landing pages, which now open the home page).
- The 3D hero is `website/machine.js`, built with [three.js](https://threejs.org/) (MIT, self-hosted in `website/vendor/three/`, loaded through an import map). Every model is made in code (no downloaded 3D models), with a small built-in physics loop. It pauses when off screen, respects *reduce motion*, and shows `screens/machine.webp` where WebGL is not available. `site.js` does the rest (scroll reveal, tilt cards, the online/offline switch, the latest release details).
- `website/_partials/`: the header, footer, `<head>` tags and icons shared by every page. A page includes one with `<!-- @include header -->`; `{{ROOT}}` in them becomes the relative path to the site root.
- `website/screens/`: the two app screenshots on the page (demo data), the 3D fallback image and `og.jpg` for link previews. `website/fonts/`: Space Grotesk, self-hosted (SIL Open Font License, `SpaceGrotesk-OFL.txt`), with a tiny file for the ₹ sign, so the site loads nothing from other servers.
- This repository can be private: the website and the downloads are published to the **public** repository [ajfan6T/billforce-releases](https://github.com/ajfan6T/billforce-releases), which holds no source code.
  - `.github/workflows/pages.yml` publishes the website to its `gh-pages` branch on every push to `main`; GitHub Pages serves it at billforce.in (the `CNAME` file comes from `npm run build:website`).
  - `.github/workflows/desktop.yml` publishes each new version there as a release with `Billforce-Setup.exe` (Windows) and `Billforce-Server.tar.gz` (the server edition, built by `npm run package:server`: the built app, a Dockerfile and `README.txt`; installed with `npm ci --omit=dev && npm start` or `docker build`). It also copies any release of this repository that is missing there, with the same files.
  - Both need the repository secret **`RELEASES_TOKEN`**: a fine-grained personal access token with *Contents: Read and write* on `ajfan6T/billforce-releases`.
- The download buttons always point to the latest release there.
- **Online billing**: the website's *Bill online* button and `billforce.in/billit/` lead to **https://billit.billforce.in**, the server edition running on a Windows PC, reached through a Cloudflare Tunnel. Setup and updating: on an always-on AWS Lightsail server with `install-linux.sh` ([docs/online-billing-aws.md](docs/online-billing-aws.md)), or on a Windows PC ([docs/online-billing-windows-pc.md](docs/online-billing-windows-pc.md)).

---

## Checks

```bash
npm run lint   # TypeScript type check
npm test                     # automated tests (business isolation, logins, backups and their schedule, documents, GST/stock postings)
npm run test:browser-engine  # the same tests on the browser edition's engine (sql.js, in-memory files, JS crypto)
npm run build:desktop        # Windows app files (dist-desktop/); npm run dist:win makes the installer (on Windows)
```

---

## Project structure

```
├── server.ts                # Express server: API, downloads, backup uploads, static files
├── electron/                # Windows app: window, printing & dialogs, self-check (--smoke-test)
├── electron-builder.yml     # Windows installer (Billforce-Setup.exe)
├── website/                 # The website on GitHub Pages (download page)
├── src/
│   ├── core/                # Business logic (runs on the server)
│   │   ├── app.ts           # Request handling: session token -> business database -> route
│   │   ├── sessions.ts      # Logins (hashed tokens in data/system.db, expiry)
│   │   ├── web.ts           # Browser printing / downloads returned with API replies
│   │   ├── business/        # Business registry & per-business databases
│   │   ├── db/              # SQLite wrapper, schema & migrations
│   │   ├── accounting/      # Ledger posting, chart of accounts, financial years
│   │   └── modules/         # Sales, quotations, purchases, purchase orders/returns, stock, GST, ...
│   ├── renderer/            # React app (pages, components, layout, themes)
│   ├── standalone/          # Browser edition: Node stand-ins (sqlite via sql.js, files in IndexedDB)
│   ├── desktop/             # Windows app: API calls go to the engine inside the app
│   └── shared/              # Types and calculations shared by server and browser
└── tests/                   # node:test suite (npm test)
```

### Data folder

```
data/
├── businesses.json          # business name -> database file
├── businesses/<id>.db       # one SQLite database per business
├── backups/<id>/            # that business's backups
├── system.db                # sign-in sessions (no business data)
└── uploads/                 # backup files waiting to be restored (removed after an hour)
```

The whole folder can be moved, or copied to another server: stop BILLFORCE, move or copy the folder, point `BILLFORCE_DATA_DIR` at it and start again. Each copy works on its own files, never on the folder it was copied from.

---

## Security

- Every request carries a session token bound to one business; a token never gives access to another business. Tokens are stored hashed, expire after 7 days unused (30 days at most) and end on logout, password change / reset or deactivation.
- Passwords are hashed with scrypt and a per-user salt. Wrong passwords lock a login for a minute, then for longer and longer (up to an hour).
- Sign-in, recovery, registration and uploads are rate limited per client address.
- Owner password recovery uses the business's recovery code (shown once at registration).
- Backups live in each business's own server folder; restores accept only uploaded Billforce backups and keep a safety copy first. Only the Windows app lets a user choose a backup folder.
- Windows app: the screens have no file or system access of their own; they talk to the engine only through one bridge (`window.billforce`), which answers the app's own window only.

## Color themes

Blue (default), green and brown palettes, switchable from the top bar, Settings or the login page (`src/renderer/styles/app.css`, `src/renderer/theme.tsx`).

## Privacy

This program will not transfer any information to other networked systems unless specifically requested by the user or the person installing or operating it. It has no analytics, crash reports or automatic update checks; it connects only when you use Supabase Cloud Sync, send a bill on WhatsApp or open a link. Full policy: https://billforce.in/privacy/

## License

This project is licensed under the [MIT License](LICENSE).
