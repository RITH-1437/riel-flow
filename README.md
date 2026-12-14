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

**Local dev:** `backend/ → npm run dev` (:3000) · `frontend/ → npm run dev` (:5173, proxies `/api`)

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

**Default rules (seeded, editable):**

```mermaid
flowchart LR
    S["Salary $1,200"] -->|"20%"| SV["Savings $240"]
    S -->|"$100 → ×4100"| CR["Cash Riel 410,000៛"]
    S -->|"40%"| DS["Daily Spending $480"]
    S -->|"rest"| PR["Payroll $380 (Unallocated)"]
```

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
