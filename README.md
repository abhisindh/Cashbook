# Cashbook — Personal Finance Web Application

**Cashbook** is a private, offline-first personal finance web application built entirely with **HTML5, CSS3, Vanilla JavaScript, and IndexedDB**.

The project focuses on building a reliable financial data system without relying on a backend, cloud database, framework, or external service. It combines transaction management with double-entry accounting, derived financial analytics, recurring financial expectations, debt tracking, savings planning, persistent notifications, data validation, backup/recovery, and automated testing.

The application can run directly in a modern browser, locally through a lightweight HTTP server, or as a static website on GitHub Pages.

> **Core design principle:** The application can recommend, remind, warn, and forecast — but it must never create or modify financial data without explicit user approval.

---

## Technical Highlights

* **Frontend:** HTML5, CSS3, Vanilla JavaScript
* **Database:** IndexedDB
* **Client-side preferences:** localStorage
* **Visualization:** Pure Vanilla SVG
* **Data exchange:** CSV and JSON
* **Testing:** Node.js-based automated test suites
* **Deployment:** Static hosting / GitHub Pages
* **Architecture:** Modular JavaScript components
* **Backend:** None
* **External database:** None
* **External analytics/tracking:** None

---

## Engineering Objectives

Cashbook was designed around several engineering goals:

1. Maintain a **single authoritative financial data source**.
2. Keep accounting calculations **derived from transaction records rather than duplicated state**.
3. Prevent accidental financial mutations through **explicit confirmation workflows**.
4. Model financial concepts such as credit cards, debts, savings, and transfers according to their accounting semantics.
5. Provide useful analytics without introducing external charting or backend dependencies.
6. Make importing, exporting, backing up, restoring, and verifying data explicit and auditable.
7. Keep the application completely private by keeping financial data inside the browser.

---

## Architecture

IndexedDB is the authoritative source of financial data.

`localStorage` is intentionally limited to lightweight application preferences such as the application name, icon, currency symbol, date format, and storage thresholds.

The database is versioned from the beginning and uses **9 dedicated object stores**:

```text
accounts
categories
transactions
recurringRules
debts
savingPlans
savingsGoals
spendingLimits
notifications
```

Derived information such as account balances, credit-card outstanding amounts, net worth, cash flow, debt outstanding, savings progress, and budget usage is calculated from the stored transaction records rather than maintained as independently mutable totals.

This reduces the risk of inconsistent financial state.

---

## Double-Entry Accounting Engine

The accounting engine distinguishes between transactions that affect income/expenses and those that merely move or settle existing assets and liabilities.

### Income

Income:

* increases the asset account balance,
* increases Net Worth,
* increases Cash Flow.

### Expense

An expense:

* decreases an asset account balance, or
* increases credit-card liability,
* decreases Net Worth,
* decreases Cash Flow.

### Transfers

Transfers move an amount between accounts:

```text
Source Account  →  Destination Account
```

The source decreases and the destination increases by exactly the same amount.

Transfers therefore:

* do not count as income,
* do not count as expenses,
* produce zero change in Net Worth.

### Credit Cards

Credit-card purchases are recorded as expenses against the credit-card account and increase its liability.

Paying the credit-card bill from a bank account is modeled as a transfer:

```text
Bank Account → Credit Card
```

This settles the liability without creating a second expense.

The application presents outstanding credit-card liability as a positive amount and never describes unused credit as available money.

---

## Debt & Loan Modeling

Cashbook distinguishes lending and borrowing from ordinary income and expenses.

### Lending

Lending money creates an asset receivable.

It is **not treated as an expense**.

When repayment is received:

```text
Receivable ↓
Cash/Bank   ↑
```

The repayment is **not treated as income**.

### Borrowing

Borrowing money creates a liability payable.

It is **not treated as income**.

When repayment is made:

```text
Liability ↓
Cash/Bank  ↓
```

The repayment is **not treated as an expense**.

Net Worth is calculated as:

```text
Net Worth =
(Bank + Cash + Lent Receivables)
-
(Credit Card Liability + Borrowed Payables)
```

---

## Analytics & Financial Projections

The application provides period-based financial analysis for:

* Today
* This Week
* This Month
* Last Month
* This Year
* Last Year
* Custom Range

Visualizations are implemented using **pure Vanilla SVG**, avoiding an external charting dependency.

The analytics layer includes:

* daily spending bar charts,
* cumulative spending line visualization,
* interactive category donut charts,
* spending pace analysis,
* month-end spending projections.

The projection model uses:

```text
Expected Pace =
(Budget Limit / Days in Month) × Current Day
```

and:

```text
Projected Spend =
Average Daily Spend × Days in Month
```

Projections are explicitly presented as estimates rather than guaranteed outcomes.

---

## Saving Plans vs. Savings Goals

Cashbook separates two different financial concepts.

### Saving Plans

Saving Plans represent recurring monthly allocation targets.

Example:

```text
Institute Fee → ₹3,500/month
```

Progress is derived from explicitly tagged transfers made during the relevant month.

### Savings Goals

Savings Goals represent accumulation objectives across time.

Example:

```text
New Laptop → ₹80,000
```

Progress is derived from explicitly tagged transfers across the lifetime of the goal.

This separation prevents recurring monthly obligations from being conflated with long-term accumulation goals.

---

## Persistent Notification System

Cashbook includes a persistent notification inbox supporting:

```text
REMINDER
ALERT
SUGGESTION
INFO
```

Notifications are designed as actionable recommendations rather than automatic financial mutations.

The system includes deduplication keys to prevent repeated identical notifications for cases such as:

* recurring financial expectations,
* credit-card dues,
* spending budgets.

Supported workflows include:

### Record Transaction

Pre-fills the transaction form using the notification context.

The user must still review and explicitly confirm the transaction.

### Not Received

Leaves the recurring rule unchanged while marking the expectation as delayed.

### Snooze

Postpones the notification for:

* 1 day
* 3 days
* 7 days

Snoozing does not modify financial data.

### Dismiss / Resolve

Updates the notification state without changing financial records.

---

## Data Import & Export

### CSV Export

Transactions can be exported as clean, portable CSV data.

### CSV Import

CSV imports perform validation of:

* headers,
* data types,
* references.

Duplicate IDs are automatically skipped, providing safe **add-only import behavior**.

Before importing, the application provides an interactive preview containing:

```text
Valid
Skipped
Invalid
```

The user explicitly confirms the import after reviewing the result.

---

## Full Database Backup & Restore

Cashbook supports complete JSON backups containing:

* all 9 IndexedDB object stores,
* application preferences.

The restore workflow includes:

1. Schema validation
2. Pre-flight record counts
3. Destructive overwrite warning
4. Explicit confirmation

Restoration requires the user to type:

```text
RESTORE
```

before the existing database can be overwritten.

This is designed to make destructive recovery operations deliberate rather than accidental.

---

## Database Verification

A dedicated verification tool audits the local database for:

* broken foreign keys,
* orphan records,
* duplicate IDs,
* invalid amounts.

Potential repairs are not performed silently.

Detected issues are presented for explicit user confirmation before financial data is modified.

---

## Storage Monitoring

Because the application stores data locally in the browser, Cashbook includes storage monitoring using:

```javascript
navigator.storage.estimate()
```

The application provides:

* storage quota estimation,
* an **80% warning threshold**,
* a **90% critical threshold**,
* historical storage growth analysis,
* 30–90 day linear capacity-runway forecasting.

---

## Project Structure

```text
Cashbook/
│
├── index.html
│
├── css/
│   └── style.css
│
├── js/
│   ├── config.js
│   ├── database.js
│   ├── calculations.js
│   ├── accounts.js
│   ├── categories.js
│   ├── transactions.js
│   ├── recurring.js
│   ├── debts.js
│   ├── plans.js
│   ├── notifications.js
│   ├── analytics.js
│   ├── csv.js
│   ├── backup.js
│   ├── storage.js
│   ├── verification.js
│   └── app.js
│
├── archive/
│   └── README.md
│
├── test/
│   ├── test-runner.js
│   └── test-validation.js
│
└── README.md
```

The codebase is separated by responsibility rather than placing the application's logic into a single JavaScript file.

The modules cover:

* configuration,
* database and migrations,
* accounting calculations,
* account management,
* category management,
* transaction processing,
* recurring rules,
* debts,
* savings and spending plans,
* notifications,
* analytics,
* CSV processing,
* backup and restore,
* storage monitoring,
* database verification,
* application control.

---

## Testing

Cashbook includes automated tests for the core financial and data-validation logic.

```bash
node test/test-runner.js
node test/test-validation.js
```

The test suites cover:

* accounting formulas,
* double-entry behavior,
* CSV parsing,
* validation,
* referential integrity.

The separation of the calculation engine from the UI also allows core financial logic to be tested independently of browser presentation.

---

## Running Locally

Cashbook requires no installation or build process.

### Open directly

On Windows PowerShell:

```powershell
Start-Process index.html
```

### Run through a local HTTP server

Using Python:

```bash
python -m http.server 8080
```

Or using Node:

```bash
npx serve .
```

Then open:

```text
http://localhost:8080
```

---

## Deployment

Cashbook is designed as a static application and can be deployed directly to GitHub Pages.

No backend server, cloud database, API, or build pipeline is required.

Typical deployment:

```text
GitHub Repository
        ↓
GitHub Pages
        ↓
Static HTML/CSS/JavaScript
        ↓
IndexedDB in the user's browser
```

Financial data remains local to the browser rather than being transmitted to the hosting server.

---

## Privacy & Data Ownership

Cashbook follows a local-first privacy model.

Transaction data, accounts, debts, plans, and other financial records remain inside the browser's IndexedDB database.

The application has:

* no backend,
* no external database,
* no tracking,
* no external analytics,
* no financial data transmission.

Because browser site data can be cleared, users are expected to maintain regular backups through the application's **More / Admin → Backup & Restore** functionality.

Personal financial backups should be stored separately in a private, encrypted offline folder and should not be committed to version control.

Additional backup practices are documented in:

```text
archive/README.md
```

---

## What This Project Demonstrates

Cashbook is primarily an engineering project focused on building a reliable client-side data system.

It demonstrates practical experience with:

* **IndexedDB database architecture**
* **Schema versioning and migrations**
* **Double-entry accounting logic**
* **Financial domain modeling**
* **State derivation from immutable transaction history**
* **Referential integrity**
* **Data validation**
* **Client-side persistence**
* **CSV parsing and validation**
* **JSON backup and disaster recovery**
* **Data integrity auditing and repair**
* **Financial analytics and forecasting**
* **SVG-based data visualization**
* **Event-driven notification workflows**
* **Modular JavaScript architecture**
* **Automated testing**
* **Privacy-first offline application design**
* **Static web deployment**

The project deliberately avoids frameworks and backend infrastructure in order to demonstrate the underlying engineering concepts directly through browser APIs, JavaScript, data structures, persistence, validation, and application architecture.
