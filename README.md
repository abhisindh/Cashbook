# Cashbook — Personal Finance Web Application

A complete, private, 100% offline personal finance management web application built strictly with **HTML5, CSS3, Vanilla JavaScript, and IndexedDB**. Designed to deploy directly as a static website on GitHub Pages or run locally without any backend server, cloud service, build step, or external database.

---

## The Fundamental Rule

> **"The app can recommend, remind, warn, and forecast — but it must never create or modify financial data without explicit user approval."**

Every financial transaction, balance adjustment, debt repayment, and savings allocation requires explicit user review and confirmation. Recurring rules, spending limit warnings, and savings suggestions generate actionable notifications, never automated mutations.

---

## Key Features

### 1. Authoritative IndexedDB Database
- IndexedDB is the authoritative single source of truth.
- `localStorage` is used strictly for lightweight preferences (app name, icon, currency symbol, date format, storage thresholds).
- Derived information (account balances, credit-card outstanding, net worth, cash flow, debt outstanding, savings progress, budget usage) is calculated on-the-fly from stored transaction records.
- Schema versioning and migration framework from day one across **9 dedicated object stores**:
  1. `accounts`
  2. `categories`
  3. `transactions`
  4. `recurringRules`
  5. `debts`
  6. `savingPlans`
  7. `savingsGoals`
  8. `spendingLimits`
  9. `notifications`

### 2. Double-Entry Accounting Engine
- **Income**: Increases asset account balance, increases Net Worth, increases Cash Flow.
- **Expense**: Decreases asset account balance (or increases credit card liability), decreases Net Worth, decreases Cash Flow.
- **Transfers**: Decreases source account and increases destination account by the exact same amount. **Does NOT count as income or expense; zero change to Net Worth.**
- **Credit Cards**:
  - Purchases are recorded as expenses against the credit card account (increasing liability).
  - Paying credit card bills from a bank account is a **transfer** from the bank to the credit card. It settles the liability and **never creates another expense**.
  - Outstanding liability is presented as a positive amount.
  - Available credit (`creditLimit - outstanding`) is **never** described as available money.
- **Debts (Lending & Borrowing)**:
  - **Lending money** creates an asset receivable; it is **not an expense**.
  - **Repayment received** reduces receivable asset and increases cash/bank; it is **not income**.
  - **Borrowing money** creates a liability payable; it is **not income**.
  - **Repayment made** reduces liability payable and decreases cash/bank; it is **not an expense**.
- **Net Worth**:
  $$\text{Net Worth} = (\text{Bank} + \text{Cash} + \text{Lent Receivables}) - (\text{Credit Card Liability} + \text{Borrowed Payables})$$

### 3. Analytics & Projections
- Period filtering: Today, This Week, This Month, Last Month, This Year, Last Year, Custom Range.
- Pure Vanilla SVG daily spending bar chart with a cumulative spending line toggle.
- Category breakdown interactive SVG donut chart.
- Spending pace and transparent linear month-end projections:
  $$\text{Expected Pace} = \frac{\text{Budget Limit}}{\text{Days in Month}} \times \text{Current Day}$$
  $$\text{Projected Spend} = \text{Average Daily Spend} \times \text{Days in Month}$$
  *Clearly annotated as estimates, not guaranteed outcomes.*

### 4. Saving Plans vs. Savings Goals
- **Saving Plans**: Monthly recurring allocation targets (e.g. Institute Fee ₹3,500/month). Progress is derived strictly from explicitly tagged transfers in that month.
- **Savings Goals**: Accumulation objectives (e.g. New Laptop ₹80,000 by target date). Progress is derived from tagged transfers across all time.

### 5. Persistent Notifications & Deduplication
- Inbox supporting `REMINDER`, `ALERT`, `SUGGESTION`, and `INFO`.
- Deduplication keys prevent repeated identical alerts for recurring rules, credit card dues, and budgets.
- Context-aware workflows:
  - **Record Transaction**: Pre-fills the transaction entry form for explicit review and confirmation.
  - **Not Received**: Leaves the recurring rule intact and marks the expectation as delayed.
  - **Snooze**: Postpones notification for 1, 3, or 7 days without altering financial data.
  - **Dismiss / Resolve**: Updates notification state without touching financial records.

### 6. CSV Import / Export & Full Backup
- **CSV Export**: Clean, portable comma-separated transactions.
- **CSV Import**: Validates headers, types, and references. Automatically **SKIPS** duplicate IDs (safe add-only behavior). Interactive preview modal shows Valid, Skipped, and Invalid counts before confirmation.
- **Full Database Backup**: Downloads complete JSON dump of all 9 stores and preferences.
- **Disaster Recovery Restore**: Schema validation, pre-flight record counts, and destructive overwrite confirmation requiring the user to explicitly type `RESTORE`.

### 7. Storage Management & Verification
- Browser Storage Quota estimation (`navigator.storage.estimate`).
- Threshold alerts at 80% (Warning) and 90% (Critical).
- Historical capacity runway forecasting (30–90 day linear growth rate).
- **Database Verification Tool**: Scans for broken foreign keys, orphan records, duplicate IDs, and invalid amounts with explicit user-confirmed repairs.

---

## File Structure

```
Cashbook/
├── index.html                  # Single-page application shell, semantic layout, dialog modals
├── css/
│   └── style.css               # Clean, responsive UI with light/dark theme variables
├── js/
│   ├── config.js               # Centralized configuration & localStorage preferences
│   ├── database.js             # IndexedDB engine, schema migrations, and batch operations
│   ├── calculations.js         # Pure accounting calculation engine
│   ├── accounts.js             # Accounts entity management (bank, cash, credit card)
│   ├── categories.js           # Categories management (income, expense, hierarchy)
│   ├── transactions.js         # Transaction operations, validations & consequence analysis
│   ├── recurring.js            # Recurring rules engine
│   ├── debts.js                # Debts & loan management (receivables & payables)
│   ├── plans.js                # Saving plans, savings goals & spending limits
│   ├── notifications.js        # Persistent notification inbox & deduplication
│   ├── analytics.js            # Dashboard KPI metrics & pure vanilla SVG charts
│   ├── csv.js                  # CSV import/export & duplicate skip engine
│   ├── backup.js               # Full database JSON backup & restore
│   ├── storage.js              # Storage quota monitor & 30-90 day growth forecasting
│   ├── verification.js         # Diagnostic referential integrity auditor & repair tools
│   └── app.js                  # App controller, router, modal bindings & setup wizard
├── archive/
│   └── README.md               # User documentation regarding private local backups
├── test/
│   ├── test-runner.js          # Headless accounting formula & double-entry test suite
│   └── test-validation.js      # CSV parser & referential integrity test suite
└── README.md                   # Application documentation
```

---

## Running the Application

### Option A: Local Browser (No installation needed)
Simply open `index.html` directly in any modern web browser:
```bash
# On Windows PowerShell
Start-Process index.html
```

### Option B: Local HTTP Server
```bash
# Using Python
python -m http.server 8080

# Or using Node
npx serve .
```
Then navigate to `http://localhost:8080`.

### Option C: GitHub Pages
1. Push this repository to GitHub.
2. Go to **Settings → Pages**.
3. Set the source branch to `main` and root `/`.
4. Your static application is live securely over HTTPS with zero backend dependencies.

---

## Running Automated Tests

Cashbook includes automated test suites to verify accounting accuracy and data validation:
```bash
node test/test-runner.js
node test/test-validation.js
```

---

## Security & Privacy

1. **Zero External Data Transmission**: All transaction data, accounts, debts, and plans remain strictly inside your browser's IndexedDB. No servers, no tracking, and no external analytics.
2. **Local Disaster Recovery**: Because clearing browser site data can delete IndexedDB databases, perform regular backups using the **More / Admin → Backup & Restore** feature and store the JSON backup file in a private, encrypted offline folder.
3. **No Public Repository Backups**: Personal financial backups must remain outside version control (see `archive/README.md`).
