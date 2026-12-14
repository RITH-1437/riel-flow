# Salary Flow

A self-hosted tracker for monthly salary, automatic payday splits, multi-currency (USD / KHR) balances and day-to-day spending.

- **Frontend:** Vue 3 + TypeScript + Vite + Tailwind CSS v4 + Pinia + Apache ECharts (Sankey)
- **Backend:** Node.js 24 + Fastify + TypeScript, using Node's built-in `node:sqlite` (no native modules)
- **Database:** SQLite at `./data/finance.db`, opened with `journal_mode=WAL` and `foreign_keys=ON`

## Run with Docker

```bash
docker compose up -d --build
```

Open `http://<host-ip>:8080` from any device on your Wi-Fi, or `http://<tailscale-name>:8080` over Tailscale.
Set `APP_PORT` to change the port and `TZ` to set the timezone (defaults to `Asia/Phnom_Penh`). The timezone decides what "today" and "payday" mean.

## Develop locally

```bash
cd backend && npm install && npm run dev      # API on :3000, DB at ../data/finance.db
cd frontend && npm install && npm run dev     # UI on :5173, proxies /api → :3000
```

## How it works

- **Payday** (Payday page → *Record payday*): logs the salary as income, creates a **pay cycle** that runs until the day before the next payday, and posts one transfer per active **allocation rule**. Everything is written in one transaction. You see a live preview first.
- **Rules** run top to bottom. *Percent* rules take a share of the gross salary. *Fixed* rules take a set amount in any currency, converted at your rate. Each rule is capped at what is left. The remainder stays in the income account as "Unallocated".
- **Budgets** on the dashboard show, for each funded account, what it received this cycle against what was spent from it. The vertical tick marks even pace (the share of the cycle that has passed).
- **Sankey:** Salary → accounts → spending categories / Remaining, converted to the base currency. If an account spends more than it received this cycle, the difference shows as "Prior balance".
- **Currencies:** each currency stores units per 1 base currency (e.g. `1 USD = 4100 KHR`). Cross-currency transfers default to that rate, and you can override the received amount.
- **Payday schedule:** a day of the month (clamped to the month's length), optionally moved off weekends.

## Backup

Settings → Backup:
- **SQLite (.db):** a consistent snapshot via `VACUUM INTO`, safe while the app is running.
- **JSON:** a full export that can be restored from the same page (replaces all data).
- **CSV:** transactions only.

You can also copy `./data/finance.db` once the stack is stopped.

## API (all under `/api`)

| Resource | Endpoints |
|---|---|
| Dashboard | `GET /dashboard` |
| Payday / cycles | `POST /payday/preview`, `POST /payday`, `GET /cycles`, `GET /cycles/current`, `GET /cycles/:id`, `DELETE /cycles/:id` |
| Transactions | `GET /transactions?from&to&kind&account_id&category_id&cycle_id&q&limit&offset`, `POST`, `PUT /:id`, `DELETE /:id`, `GET /transactions.csv` |
| Accounts | `GET`, `POST`, `PUT /:id`, `DELETE /:id` |
| Rules | `GET`, `POST`, `PUT /:id`, `PUT /rules/order`, `DELETE /:id` |
| Settings | `GET/PUT /settings`, `/currencies[/:code]`, `/categories[/:id]` |
| Backup | `GET /backup/sqlite`, `GET /backup/json`, `POST /backup/restore` |
