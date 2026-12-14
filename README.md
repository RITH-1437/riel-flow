# Salary Flow

Self-hosted salary, payday-split and multi-currency (USD / KHR) expense tracker.

`Vue 3 · Vite · Tailwind · ECharts` → `Fastify · node:sqlite` → `SQLite (WAL)`

---

## 🚀 Quick start

```mermaid
flowchart LR
    A["docker compose up -d --build"] --> B["http://HOST-IP:8080"]
    B --> C["📶 Wi-Fi devices"]
    B --> D["🔒 Tailscale devices"]
```

| Env | Default | Purpose |
|---|---|---|
| `APP_PORT` | `8080` | Web port |
| `TZ` | `Asia/Phnom_Penh` | Defines "today" & payday |

📱 **On your phone:** follow [docs/TAILSCALE.md](docs/TAILSCALE.md), then *Add to Home Screen* to get the app icon, full-screen.
⚡ **Auto-start on sign-in:** `scripts\install-autostart.ps1` once, then `scripts\salary-flow.ps1` for status. See [docs/AUTOSTART.md](docs/AUTOSTART.md).

**Local dev:** `backend/ → npm run dev` (:3000) · `frontend/ → npm run dev` (:5173, proxies `/api`)

```mermaid
flowchart LR
    DEV["npm run dev<br/>(tsx, src/)"] --> DDB[("data/finance.dev.db")]
    DOCK["Docker / npm start<br/>(dist/)"] --> PDB[("data/finance.db")]
    ENV["DB_PATH=…"] -.->|overrides both| DDB & PDB
```

Dev and Docker never share a database file, so both can run at once.

---

## 🏗️ Architecture

```mermaid
flowchart LR
    U["📱 Browser"] -->|":8080"| N["nginx<br/>(frontend container)"]
    N -->|"static files"| V["Vue SPA"]
    N -->|"/api/*"| F["Fastify API<br/>(backend container)"]
    F --> DB[("./data/finance.db<br/>WAL · foreign_keys")]
```

---

## 💸 Payday flow

```mermaid
flowchart TD
    P["💰 Record payday<br/>amount · account · date"] --> PV["👀 Live split preview"]
    PV --> TX{{"One DB transaction"}}
    TX --> I["➕ Income txn → Payroll"]
    TX --> C["📅 New cycle<br/>payday → day before next payday"]
    TX --> R["⚙️ Apply rules top → bottom"]
    R --> R1["% rule → share of gross"]
    R --> R2["Fixed rule → amount (any currency, converted)"]
    R1 & R2 --> CAP["Capped at what's left"]
    CAP --> T["⇄ Transfer to target account"]
    CAP --> U["Remainder → stays as Unallocated"]
```

**Default buckets (seeded, editable) — example with $1,000:**

```mermaid
flowchart LR
    S["💰 Salary $1,000"]

    subgraph SAVE["🏦 Savings 25% + goals"]
        PS["Personal Saving 15% · $150"]
        EF["Emergency Fund 5% · $50"]
        IV["Investment 5% · $50"]
        GS["Goal Saving · $30"]
        GC["Gifts & Ceremonies 2% · $20"]
    end

    subgraph NEED["🏠 Needs (stay in Payroll / Cash Riel)"]
        RH["Rent / Housing · $200"]
        UT["Utilities · $40"]
        FS["Family Support · $50 → 205,000៛"]
        FG["Food & Groceries · $150 → 615,000៛"]
        TP["Transport · $40 → 164,000៛"]
    end

    subgraph WANT["🎉 Daily & wants 18%"]
        DS["Daily Spending 10% · $100"]
        EN["Entertainment 5% · $50"]
        SH["Shopping & Personal Care 3% · $30"]
    end

    S --> SAVE
    S --> NEED
    S --> WANT
    S --> UN["Unallocated · $40"]
```

| Order | Rule | Type | → Account |
|---|---|---|---|
| 1 | Personal Saving | 15% | Savings |
| 2 | Emergency Fund | 5% | Emergency Fund |
| 3 | Investment | 5% | Investment |
| 4 | Rent / Housing | $200 | Payroll |
| 5 | Utilities | $40 | Payroll |
| 6 | Loan / Installment *(off)* | $50 | Payroll |
| 7 | Insurance / Health *(off)* | $15 | Payroll |
| 8 | Family Support | $50 | Cash Riel (KHR) |
| 9 | Food & Groceries | $150 | Cash Riel (KHR) |
| 10 | Transport | $40 | Cash Riel (KHR) |
| 11 | Goal Saving | $30 | Goals |
| 12 | Daily Spending | 10% | Daily Spending |
| 13 | Entertainment | 5% | Daily Spending |
| 14 | Shopping & Personal Care | 3% | Daily Spending |
| 15 | Gifts & Ceremonies | 2% | Goals |

---

## 📊 Dashboard flow (Sankey)

```mermaid
flowchart LR
    SAL["Salary"] --> A1["Account"]
    OI["Other income"] --> A1
    PB["Prior balance<br/>(overspent)"] --> A1
    A1 --> CAT["Expense categories"]
    A1 --> REM["Remaining"]
```

All values are converted to the **base currency**.

```mermaid
flowchart LR
    AL["Allocated this cycle"] --> BB["Budget bar"]
    SP["Spent this cycle"] --> BB
    PACE["Days elapsed / total"] --> BB
    BB --> OK["✅ left"]
    BB --> AH["▲ ahead of pace"]
    BB --> OV["⚠ over budget"]
```

---

## 🧾 Daily use

```mermaid
flowchart LR
    K["Press N / tap +"] --> Q["Quick add"]
    Q --> E["Expense<br/>account · category"]
    Q --> IN["Income"]
    Q --> TR["Transfer<br/>USD ⇄ KHR auto-converted<br/>(override actual rate)"]
    E & IN & TR --> D["Balances · budgets · Sankey update"]
```

---

## 💱 Currency

```mermaid
flowchart LR
    X["Amount in KHR"] -->|"÷ per_base"| B["Base (USD)"]
    B -->|"× per_base"| Y["Amount in target currency"]
```

`1 USD = 4100 KHR` → edit in **Settings → Currencies**. Change the base currency and every rate is rebased automatically.

---

## 💾 Backup

```mermaid
flowchart LR
    ST["Settings → Backup"] --> DB1["📦 .db snapshot<br/>(VACUUM INTO, safe while running)"]
    ST --> J["🗂️ JSON export"]
    ST --> CSV["📄 Transactions CSV"]
    J -->|"Restore from JSON"| RS["♻️ Replace all data"]
```

---

## 🗄️ Data model

```mermaid
erDiagram
    CURRENCIES ||--o{ ACCOUNTS : "denominates"
    ACCOUNTS ||--o{ TRANSACTIONS : "account_id / to_account_id"
    CATEGORIES ||--o{ TRANSACTIONS : "category_id"
    ACCOUNTS ||--o{ ALLOCATION_RULES : "target"
    CYCLES ||--o{ TRANSACTIONS : "generated salary + splits"
    CYCLES ||--o{ CYCLE_ALLOCATIONS : "recorded split"
    ALLOCATION_RULES ||--o{ CYCLE_ALLOCATIONS : "rule_id"
```

---

## 🔌 API (`/api`)

| Area | Endpoints |
|---|---|
| Dashboard | `GET /dashboard` |
| Payday | `POST /payday/preview` · `POST /payday` |
| Cycles | `GET /cycles` · `GET /cycles/current` · `GET/DELETE /cycles/:id` |
| Transactions | `GET/POST /transactions` · `PUT/DELETE /transactions/:id` · `GET /transactions.csv` |
| Accounts | `GET/POST /accounts` · `PUT/DELETE /accounts/:id` |
| Rules | `GET/POST /rules` · `PUT /rules/order` · `PUT/DELETE /rules/:id` |
| Settings | `/settings` · `/currencies[/:code]` · `/categories[/:id]` |
| Backup | `GET /backup/sqlite` · `GET /backup/json` · `POST /backup/restore` |
