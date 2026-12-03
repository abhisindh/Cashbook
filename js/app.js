/**
 * js/app.js - Main Application Controller, Router & UI Coordinator
 * 
 * Binds UI components to IndexedDB data models and accounting calculations.
 * Ensures zero automatic financial mutation and explicit user confirmations.
 */

(function(window) {
  'use strict';

  class AppController {
    constructor() {
      this.currentView = 'analytics';
      this.currentPlansSub = 'saving_plans';
      this.currentAdminSub = 'accounts';
      this.notifFilter = 'active';
      this.activePeriod = 'this_month';
      this.pendingAction = null; // For modal confirmations
      this.cachedData = {};
    }

    async init() {
      try {
        await window.CashbookDB.init();
        window.CashbookConfig.applyToDOM();

        // Subscribe to notifications updates
        window.CashbookNotifications.subscribe(() => {
          this.updateNotificationBadges();
          if (this.currentView === 'notifications') {
            this.renderNotificationsView();
          }
        });

        // Attach all event handlers
        this.bindEvents();

        // Check if first-time launch
        const accountsCount = await window.CashbookDB.count('accounts');
        if (accountsCount === 0) {
          this.openSetupWizard();
        } else {
          // Normal launch
          await this.refreshAll();
          // Evaluate background triggers (eval only, no mutation)
          window.CashbookNotifications.evaluateTriggers();
          window.CashbookStorage.checkStorageAlerts();
        }
      } catch (err) {
        console.error('App initialization error:', err);
        alert('Failed to initialize Cashbook database: ' + err.message);
      }
    }

    // ==========================================
    // DATA LOADING & REFRESH
    // ==========================================
    async loadAllData() {
      const db = window.CashbookDB;
      const accounts = await db.getAll('accounts');
      const categories = await db.getAll('categories');
      const transactions = await window.CashbookTransactions.getAll();
      const debts = await db.getAll('debts');
      const recurringRules = await db.getAll('recurringRules');
      const savingPlans = await db.getAll('savingPlans');
      const savingsGoals = await db.getAll('savingsGoals');
      const spendingLimits = await db.getAll('spendingLimits');

      // Derived calculations
      const accountBalances = window.CashbookCalculations.calculateAccountBalances(accounts, transactions, debts);
      const calculatedDebts = window.CashbookCalculations.calculateDebts(debts, transactions);
      const netWorth = window.CashbookCalculations.calculateNetWorth(accountBalances, calculatedDebts);

      this.cachedData = {
        accounts,
        categories,
        transactions,
        debts,
        recurringRules,
        savingPlans,
        savingsGoals,
        spendingLimits,
        accountBalances,
        calculatedDebts,
        netWorth
      };

      return this.cachedData;
    }

    async refreshAll() {
      await this.loadAllData();
      this.updateNotificationBadges();

      switch (this.currentView) {
        case 'analytics':
          this.renderAnalyticsView();
          break;
        case 'transactions':
          this.renderTransactionsView();
          break;
        case 'notifications':
          this.renderNotificationsView();
          break;
        case 'plans':
          this.renderPlansView();
          break;
        case 'admin':
          this.renderAdminView();
          break;
      }
    }

    async updateNotificationBadges() {
      const unread = await window.CashbookNotifications.getUnreadCount();
      const headerBadge = document.getElementById('header-notif-count');
      const navBadge = document.getElementById('nav-notif-badge');

      if (unread > 0) {
        headerBadge.textContent = unread;
        headerBadge.style.display = 'flex';
        navBadge.textContent = unread;
        navBadge.style.display = 'inline-block';
      } else {
        headerBadge.style.display = 'none';
        navBadge.style.display = 'none';
      }
    }

    // ==========================================
    // NAVIGATION & VIEW SWITCHING
    // ==========================================
    switchView(viewName) {
      this.currentView = viewName;

      // Update primary navigation tabs
      document.querySelectorAll('.app-nav .nav-tab').forEach(tab => {
        tab.classList.toggle('active', tab.getAttribute('data-view') === viewName);
      });

      // Show selected section
      document.querySelectorAll('.app-content .view-section').forEach(sec => {
        sec.classList.remove('active');
      });
      const activeSec = document.getElementById(`view-${viewName}`);
      if (activeSec) activeSec.classList.add('active');

      // Render view content
      this.refreshAll();
      window.scrollTo(0, 0);
    }

    switchPlansSub(subName) {
      this.currentPlansSub = subName;
      document.querySelectorAll('#view-plans .sub-tab').forEach(t => {
        t.classList.toggle('active', t.getAttribute('data-plans-sub') === subName);
      });
      document.querySelectorAll('#view-plans .plans-subview').forEach(v => {
        v.style.display = 'none';
      });
      const target = document.getElementById(`plans-sub-${subName}`);
      if (target) target.style.display = 'block';
      this.renderPlansView();
    }

    switchAdminSub(subName) {
      this.currentAdminSub = subName;
      document.querySelectorAll('#view-admin .sub-tab').forEach(t => {
        t.classList.toggle('active', t.getAttribute('data-admin-sub') === subName);
      });
      document.querySelectorAll('#view-admin .admin-subview').forEach(v => {
        v.style.display = 'none';
      });
      const target = document.getElementById(`admin-sub-${subName}`);
      if (target) target.style.display = 'block';
      this.renderAdminView();
    }

    // ==========================================
    // VIEW RENDERING: ANALYTICS (DASHBOARD)
    // ==========================================
    renderAnalyticsView() {
      const data = this.cachedData;
      if (!data.transactions) return;

      const customStart = document.getElementById('custom-start-date').value;
      const customEnd = document.getElementById('custom-end-date').value;
      const dateRange = window.CashbookAnalytics.getDateRange(this.activePeriod, customStart, customEnd);

      // Filter transactions for period
      const periodTx = window.CashbookCalculations.filterTransactionsByDate(data.transactions, dateRange.start, dateRange.end);
      const summary = window.CashbookCalculations.calculatePeriodSummary(periodTx);

      // 1. KPI Cards
      const netWorthEl = document.getElementById('kpi-net-worth');
      const netWorthSubEl = document.getElementById('kpi-net-worth-sub');
      const incomeEl = document.getElementById('kpi-income');
      const expenseEl = document.getElementById('kpi-expenses');
      const cashFlowEl = document.getElementById('kpi-cash-flow');

      netWorthEl.textContent = window.CashbookConfig.formatCurrency(data.netWorth.netWorth);
      netWorthEl.className = `kpi-value ${data.netWorth.netWorth >= 0 ? 'positive' : 'negative'}`;
      netWorthSubEl.textContent = `Assets: ${window.CashbookConfig.formatCurrency(data.netWorth.totalAssets)} | Liabilities: ${window.CashbookConfig.formatCurrency(data.netWorth.totalLiabilities)}`;

      incomeEl.textContent = window.CashbookConfig.formatCurrency(summary.income);
      expenseEl.textContent = window.CashbookConfig.formatCurrency(summary.expenses);

      cashFlowEl.textContent = window.CashbookConfig.formatCurrency(summary.netCashFlow);
      cashFlowEl.className = `kpi-value ${summary.netCashFlow >= 0 ? 'positive' : 'negative'}`;

      // 2. Daily Spending Chart
      const dailySpending = window.CashbookCalculations.calculateDailySpending(periodTx, dateRange.start, dateRange.end);
      const chartContainer = document.getElementById('daily-spending-chart-container');
      window.CashbookAnalytics.renderDailySpendingChart(chartContainer, dailySpending, window.CashbookAnalytics.showCumulativeChart);

      // 3. Category Breakdown Donut Chart & List
      const catSpending = window.CashbookCalculations.calculateCategorySpending(periodTx, data.categories);
      const donutContainer = document.getElementById('category-donut-chart-container');
      window.CashbookAnalytics.renderDonutChart(donutContainer, catSpending.breakdown);

      const catListEl = document.getElementById('category-breakdown-list');
      if (catSpending.breakdown.length === 0) {
        catListEl.innerHTML = '<p class="form-help" style="text-align: center;">No expenses recorded in this period.</p>';
      } else {
        const colors = ['#3b82f6', '#10b981', '#f59e0b', '#ef4444', '#8b5cf6', '#ec4899', '#06b6d4', '#14b8a6', '#f97316', '#6366f1'];
        catListEl.innerHTML = catSpending.breakdown.map((item, idx) => `
          <div class="cat-breakdown-item">
            <div class="cat-breakdown-meta">
              <div class="cat-dot" style="background-color: ${colors[idx % colors.length]};"></div>
              <span>${this.escapeHTML(item.name)}</span>
            </div>
            <div>
              <strong>${window.CashbookConfig.formatCurrency(item.amount)}</strong>
              <span class="form-help" style="margin-left: 4px;">(${item.percentage.toFixed(1)}%)</span>
            </div>
          </div>
        `).join('');
      }

      // 4. Spending Pace & Projections (Current Month)
      this.renderSpendingPace(data);

      // 5. Dashboard Accounts Overview Table
      this.renderDashboardAccounts(data);

      // 6. Recent Transactions Table (Latest 6)
      this.renderDashboardRecentTx(data.transactions);
    }

    renderSpendingPace(data) {
      const paceContentEl = document.getElementById('spending-pace-content');
      const todayISO = window.CashbookConfig.getTodayISO();
      const currentMonth = todayISO.substring(0, 7);

      const budgetUsages = window.CashbookCalculations.calculateBudgetUsage(data.spendingLimits, data.transactions, data.categories, currentMonth);

      if (budgetUsages.length === 0) {
        paceContentEl.innerHTML = `
          <div class="empty-state" style="padding: 16px;">
            <p>No monthly spending limits configured.</p>
            <button class="btn btn-secondary" id="dash-create-limit-btn" style="font-size: 12px;">Set a Spending Limit</button>
          </div>
        `;
        document.getElementById('dash-create-limit-btn')?.addEventListener('click', () => {
          this.switchView('plans');
          this.switchPlansSub('spending_limits');
          this.openSpendingLimitModal();
        });
        return;
      }

      // Render pace cards for active limits
      paceContentEl.innerHTML = budgetUsages.map(b => {
        const paceClass = b.isOverBudget ? 'over' : (b.isAheadOfPace ? 'ahead' : '');
        const pctClamped = Math.min(100, b.percentage);
        const fillClass = b.isOverBudget ? 'danger' : (b.percentage > 80 ? 'warning' : 'success');

        const paceDiffText = b.paceDifference > 0
          ? `${window.CashbookConfig.formatCurrency(b.paceDifference)} ahead of pace`
          : `${window.CashbookConfig.formatCurrency(Math.abs(b.paceDifference))} under pace`;

        return `
          <div class="pace-box ${paceClass}">
            <div class="pace-header">
              <span>${this.escapeHTML(b.categoryName)}</span>
              <span>${window.CashbookConfig.formatCurrency(b.spent)} / ${window.CashbookConfig.formatCurrency(b.limitAmount)} (${b.percentage.toFixed(1)}%)</span>
            </div>
            <div class="progress-bar-bg">
              <div class="progress-bar-fill ${fillClass}" style="width: ${pctClamped}%;"></div>
            </div>
            <div class="pace-meta">
              Day ${b.currentDay} of ${b.daysInMonth} &bull; Expected pace: ${window.CashbookConfig.formatCurrency(b.expectedPace)} &bull; <strong>${paceDiffText}</strong>
            </div>
            <div class="pace-meta" style="margin-top: 4px;">
              Average: ${window.CashbookConfig.formatCurrency(b.avgDailySpending)}/day &bull;
              Projected month-end: <strong>${window.CashbookConfig.formatCurrency(b.projectedMonthEnd)}</strong>
              (${b.projectedDifference > 0 ? '+' + window.CashbookConfig.formatCurrency(b.projectedDifference) + ' over limit' : 'within budget'})
            </div>
            <div class="pace-disclaimer">
              * Projections are linear estimates based on current period spending pace, not guaranteed outcomes.
            </div>
          </div>
        `;
      }).join('');
    }

    renderDashboardAccounts(data) {
      const tbody = document.querySelector('#dashboard-accounts-table tbody');
      if (!tbody) return;

      const activeAccounts = data.accounts.filter(a => a.active);
      if (activeAccounts.length === 0) {
        tbody.innerHTML = '<tr><td colspan="5" style="text-align: center; color: var(--text-muted);">No active accounts.</td></tr>';
        return;
      }

      tbody.innerHTML = activeAccounts.map(acc => {
        const bal = data.accountBalances[acc.id] || { balance: 0, outstanding: 0, availableCredit: 0 };
        const isCreditCard = acc.type === 'credit_card';

        let balText = '';
        let availCreditText = '&mdash;';

        if (isCreditCard) {
          balText = `<span class="negative" title="Outstanding Liability">${window.CashbookConfig.formatCurrency(bal.outstanding)} (Liability)</span>`;
          availCreditText = `<span title="Available Credit Line">${window.CashbookConfig.formatCurrency(bal.availableCredit)}</span>`;
        } else {
          balText = `<span class="${bal.balance >= 0 ? 'positive' : 'negative'}">${window.CashbookConfig.formatCurrency(bal.balance)}</span>`;
        }

        const typeLabel = acc.type === 'credit_card' ? 'Credit Card' : (acc.type === 'bank' ? 'Bank' : 'Cash');

        return `
          <tr>
            <td><strong>${this.escapeHTML(acc.name)}</strong></td>
            <td><span class="badge ${isCreditCard ? 'badge-debt' : 'badge-adjustment'}">${typeLabel}</span></td>
            <td>${balText}</td>
            <td>${availCreditText}</td>
            <td>
              ${isCreditCard ? `
                <button class="btn btn-secondary quick-pay-card-btn" data-acc-id="${acc.id}" style="font-size: 11px; padding: 2px 6px;">
                  Pay Card
                </button>
              ` : `
                <span class="badge badge-income" style="font-size: 10px;">Active</span>
              `}
            </td>
          </tr>
        `;
      }).join('');

      // Bind Pay Card buttons
      tbody.querySelectorAll('.quick-pay-card-btn').forEach(btn => {
        btn.addEventListener('click', (e) => {
          const accId = e.currentTarget.getAttribute('data-acc-id');
          this.openAddTransactionModal('transfer', { toAccountId: accId, remark: 'Credit Card Bill Payment' });
        });
      });
    }

    renderDashboardRecentTx(transactions) {
      const tbody = document.querySelector('#dashboard-recent-tx-table tbody');
      if (!tbody) return;

      const recent = transactions.filter(tx => tx.type !== 'retrospective_offset').slice(0, 6);
      if (recent.length === 0) {
        tbody.innerHTML = '<tr><td colspan="6" style="text-align: center; color: var(--text-muted);">No transactions recorded yet.</td></tr>';
        return;
      }

      tbody.innerHTML = recent.map(tx => this.renderTxRow(tx, false)).join('');
      this.bindTxRowActions(tbody);
    }

    // ==========================================
    // VIEW RENDERING: TRANSACTIONS LIST
    // ==========================================
    renderTransactionsView() {
      const data = this.cachedData;
      if (!data.transactions) return;

      const searchVal = document.getElementById('tx-search-input').value.toLowerCase().trim();
      const typeFilter = document.getElementById('tx-filter-type').value;
      const accFilter = document.getElementById('tx-filter-account').value;
      const catFilter = document.getElementById('tx-filter-category').value;

      // Populate filter dropdowns if empty
      this.populateTransactionFilters(data.accounts, data.categories);

      // Filter transactions
      const filtered = data.transactions.filter(tx => {
        if (tx.type === 'retrospective_offset') return false;
        if (typeFilter && tx.type !== typeFilter) return false;
        if (accFilter && tx.accountId !== accFilter && tx.fromAccountId !== accFilter && tx.toAccountId !== accFilter) return false;
        if (catFilter && tx.categoryId !== catFilter) return false;
        if (searchVal) {
          const amtStr = String(tx.amount);
          const remarkStr = (tx.remark || '').toLowerCase();
          if (!amtStr.includes(searchVal) && !remarkStr.includes(searchVal)) return false;
        }
        return true;
      });

      const tbody = document.getElementById('full-transactions-tbody');
      const emptyState = document.getElementById('tx-empty-state');

      if (filtered.length === 0) {
        tbody.innerHTML = '';
        emptyState.style.display = 'block';
      } else {
        emptyState.style.display = 'none';
        tbody.innerHTML = filtered.map(tx => this.renderTxRow(tx, true)).join('');
        this.bindTxRowActions(tbody);
      }
    }

    populateTransactionFilters(accounts, categories) {
      const accSelect = document.getElementById('tx-filter-account');
      const catSelect = document.getElementById('tx-filter-category');

      if (accSelect.options.length <= 1) {
        accounts.forEach(a => {
          const opt = document.createElement('option');
          opt.value = a.id;
          opt.textContent = a.name;
          accSelect.appendChild(opt);
        });
      }

      if (catSelect.options.length <= 1) {
        categories.forEach(c => {
          const opt = document.createElement('option');
          opt.value = c.id;
          opt.textContent = `${c.name} (${c.type})`;
          catSelect.appendChild(opt);
        });
      }
    }

    renderTxRow(tx, isFullTable = false) {
      const data = this.cachedData;
      const accMap = new Map((data.accounts || []).map(a => [a.id, a]));
      const catMap = new Map((data.categories || []).map(c => [c.id, c]));

      let badgeClass = 'badge-adjustment';
      let typeLabel = tx.type;
      let accountDisplay = '';
      let categoryDisplay = '';
      let amountClass = '';

      switch (tx.type) {
        case 'income':
          badgeClass = 'badge-income';
          typeLabel = 'Income';
          accountDisplay = accMap.get(tx.accountId)?.name || 'Account';
          categoryDisplay = catMap.get(tx.categoryId)?.name || 'General Income';
          amountClass = 'positive';
          break;
        case 'expense':
          badgeClass = 'badge-expense';
          typeLabel = 'Expense';
          accountDisplay = accMap.get(tx.accountId)?.name || 'Account';
          categoryDisplay = catMap.get(tx.categoryId)?.name || 'General Expense';
          amountClass = 'negative';
          break;
        case 'transfer':
          badgeClass = 'badge-transfer';
          typeLabel = 'Transfer';
          const fromName = accMap.get(tx.fromAccountId)?.name || 'Source';
          const toName = accMap.get(tx.toAccountId)?.name || 'Dest';
          accountDisplay = `${fromName} &rarr; ${toName}`;
          categoryDisplay = tx.savingPlanId ? 'Saving Plan' : (tx.savingsGoalId ? 'Savings Goal' : 'Internal Transfer');
          break;
        case 'adjustment':
          badgeClass = 'badge-adjustment';
          typeLabel = 'Adjustment';
          accountDisplay = accMap.get(tx.accountId)?.name || 'Account';
          categoryDisplay = 'Reconciliation';
          break;
        case 'retrospective_offset':
          badgeClass = 'badge-adjustment';
          typeLabel = 'Retrospective Balance Offset';
          accountDisplay = accMap.get(tx.accountId)?.name || 'Account';
          categoryDisplay = 'Keeps current balance unchanged';
          break;
        case 'debt_lend':
          badgeClass = 'badge-debt';
          typeLabel = 'Debt: Lent';
          accountDisplay = `From ${accMap.get(tx.fromAccountId)?.name || 'Account'}`;
          categoryDisplay = 'Money Lent (Receivable)';
          break;
        case 'debt_borrow':
          badgeClass = 'badge-debt';
          typeLabel = 'Debt: Borrowed';
          accountDisplay = `To ${accMap.get(tx.toAccountId)?.name || 'Account'}`;
          categoryDisplay = 'Money Borrowed (Liability)';
          break;
        case 'debt_repayment':
          badgeClass = 'badge-debt';
          typeLabel = 'Debt Repayment';
          const accName = accMap.get(tx.toAccountId || tx.fromAccountId || tx.accountId)?.name || 'Account';
          accountDisplay = accName;
          categoryDisplay = 'Debt Repayment';
          break;
      }

      const formattedAmount = window.CashbookConfig.formatCurrency(tx.amount);
      const formattedDate = window.CashbookConfig.formatDate(tx.date);
      return `
        <tr data-tx-id="${tx.id}">
          <td>${formattedDate}</td>
          <td><span class="badge ${badgeClass}">${typeLabel}</span></td>
          <td>${accountDisplay}</td>
          ${isFullTable ? `<td>${this.escapeHTML(categoryDisplay)}</td>` : ''}
          <td>${this.escapeHTML(tx.remark || (isFullTable ? '' : categoryDisplay))}</td>
          <td><strong class="${amountClass}">${formattedAmount}</strong></td>
          <td>
            <div style="display: flex; gap: 4px;">
              <button class="btn btn-ghost btn-icon edit-tx-btn" title="Edit" style="width: 28px; height: 28px;">
                <span class="material-icons" style="font-size: 16px;">edit</span>
              </button>
              <button class="btn btn-ghost btn-icon delete-tx-btn" title="Delete" style="width: 28px; height: 28px; color: var(--danger);">
                <span class="material-icons" style="font-size: 16px;">delete</span>
              </button>
            </div>
          </td>
        </tr>
      `;
    }

    bindTxRowActions(container) {
      container.querySelectorAll('.edit-tx-btn').forEach(btn => {
        btn.addEventListener('click', (e) => {
          const row = e.currentTarget.closest('tr');
          const txId = row.getAttribute('data-tx-id');
          this.openEditTransactionModal(txId);
        });
      });

      container.querySelectorAll('.delete-tx-btn').forEach(btn => {
        btn.addEventListener('click', (e) => {
          const row = e.currentTarget.closest('tr');
          const txId = row.getAttribute('data-tx-id');
          this.confirmDeleteTransaction(txId);
        });
      });
    }

    // ==========================================
    // VIEW RENDERING: NOTIFICATIONS
    // ==========================================
    async renderNotificationsView() {
      const container = document.getElementById('notifications-list-container');
      const emptyState = document.getElementById('notif-empty-state');
      if (!container) return;

      const allNotifs = await window.CashbookNotifications.getAll();
      let displayed = [];

      if (this.notifFilter === 'active') {
        displayed = await window.CashbookNotifications.getActive();
      } else {
        displayed = allNotifs.filter(n => n.status === 'resolved' || n.status === 'dismissed');
      }

      if (displayed.length === 0) {
        container.innerHTML = '';
        emptyState.style.display = 'block';
        return;
      }

      emptyState.style.display = 'none';

      container.innerHTML = displayed.map(n => {
        const priorityClass = `priority-${n.priority || 'normal'}`;
        let iconName = 'notifications';
        if (n.type === 'ALERT') iconName = 'warning';
        if (n.type === 'SUGGESTION') iconName = 'lightbulb';
        if (n.type === 'REMINDER') iconName = 'alarm';

        const isHistorical = n.status === 'resolved' || n.status === 'dismissed';

        return `
          <div class="notif-card ${priorityClass}" data-notif-id="${n.id}">
            <div class="notif-icon">
              <span class="material-icons">${iconName}</span>
            </div>
            <div class="notif-body">
              <div class="notif-title">${this.escapeHTML(n.title)}</div>
              <div class="notif-message">${this.escapeHTML(n.message)}</div>
              <div class="notif-actions">
                ${!isHistorical && n.sourceType === 'recurring' ? `
                  <button class="btn btn-primary notif-record-tx-btn" style="font-size: 11px; padding: 3px 8px;">
                    <span class="material-icons" style="font-size: 14px;">check</span> Record Transaction
                  </button>
                  <button class="btn btn-secondary notif-delayed-btn" style="font-size: 11px; padding: 3px 8px;">
                    Not Received
                  </button>
                  <button class="btn btn-secondary notif-snooze-btn" data-days="3" style="font-size: 11px; padding: 3px 8px;">
                    Snooze 3d
                  </button>
                ` : ''}

                ${!isHistorical && n.sourceType === 'debt' ? `
                  <button class="btn btn-primary notif-repay-debt-btn" style="font-size: 11px; padding: 3px 8px;">
                    Record Repayment
                  </button>
                  <button class="btn btn-secondary notif-snooze-btn" data-days="7" style="font-size: 11px; padding: 3px 8px;">
                    Snooze 7d
                  </button>
                ` : ''}

                ${!isHistorical && n.sourceType === 'backup' ? `
                  <button class="btn btn-primary notif-backup-btn" style="font-size: 11px; padding: 3px 8px;">
                    Backup Now
                  </button>
                ` : ''}

                ${!isHistorical && n.sourceType === 'storage' ? `
                  <button class="btn btn-primary notif-storage-btn" style="font-size: 11px; padding: 3px 8px;">
                    Manage Storage
                  </button>
                ` : ''}

                ${!isHistorical ? `
                  <button class="btn btn-ghost notif-resolve-btn" style="font-size: 11px; padding: 3px 8px;">
                    Resolve
                  </button>
                  <button class="btn btn-ghost notif-dismiss-btn" style="font-size: 11px; padding: 3px 8px;">
                    Dismiss
                  </button>
                ` : `
                  <span class="badge badge-adjustment" style="font-size: 10px;">Status: ${n.status}</span>
                `}
              </div>
            </div>
          </div>
        `;
      }).join('');

      // Bind notification action buttons
      container.querySelectorAll('.notif-card').forEach(card => {
        const notifId = card.getAttribute('data-notif-id');
        const notif = displayed.find(n => n.id === notifId);

        card.querySelector('.notif-record-tx-btn')?.addEventListener('click', () => {
          // Pre-fill transaction flow from notification payload
          const p = notif.payload || {};
          this.openAddTransactionModal(p.type || 'income', {
            amount: p.amount,
            accountId: p.accountId,
            categoryId: p.categoryId,
            date: p.date,
            recurringRuleId: p.ruleId,
            remark: p.remark || notif.title
          });
          // After user confirms the transaction, notification will be resolved
          this.activeRecurringNotifId = notifId;
        });

        card.querySelector('.notif-delayed-btn')?.addEventListener('click', async () => {
          await window.CashbookNotifications.markDelayed(notifId);
          this.renderNotificationsView();
        });

        card.querySelectorAll('.notif-snooze-btn').forEach(btn => {
          btn.addEventListener('click', async (e) => {
            const days = parseInt(e.currentTarget.getAttribute('data-days'), 10) || 1;
            await window.CashbookNotifications.snooze(notifId, days);
            this.renderNotificationsView();
          });
        });

        card.querySelector('.notif-repay-debt-btn')?.addEventListener('click', () => {
          const p = notif.payload || {};
          this.openDebtRepaymentModal(p.debtId);
        });

        card.querySelector('.notif-backup-btn')?.addEventListener('click', () => {
          this.switchView('admin');
          this.switchAdminSub('backup');
        });

        card.querySelector('.notif-storage-btn')?.addEventListener('click', () => {
          this.switchView('admin');
          this.switchAdminSub('storage');
        });

        card.querySelector('.notif-resolve-btn')?.addEventListener('click', async () => {
          await window.CashbookNotifications.resolve(notifId);
          this.renderNotificationsView();
        });

        card.querySelector('.notif-dismiss-btn')?.addEventListener('click', async () => {
          await window.CashbookNotifications.dismiss(notifId);
          this.renderNotificationsView();
        });
      });
    }

    // ==========================================
    // VIEW RENDERING: PLANS
    // ==========================================
    renderPlansView() {
      const data = this.cachedData;

      switch (this.currentPlansSub) {
        case 'saving_plans':
          this.renderSavingPlansSub(data);
          break;
        case 'savings_goals':
          this.renderSavingsGoalsSub(data);
          break;
        case 'spending_limits':
          this.renderSpendingLimitsSub(data);
          break;
        case 'recurring_rules':
          this.renderRecurringRulesSub(data);
          break;
        case 'debts':
          this.renderDebtsSub(data);
          break;
      }
    }

    renderSavingPlansSub(data) {
      const container = document.getElementById('saving-plans-list');
      const todayISO = window.CashbookConfig.getTodayISO();
      const currentMonth = todayISO.substring(0, 7);

      const plans = window.CashbookCalculations.calculateSavingPlansProgress(data.savingPlans, data.transactions, currentMonth);

      if (plans.length === 0) {
        container.innerHTML = `
          <div class="empty-state">
            <span class="material-icons">savings</span>
            <h3>No Saving Plans</h3>
            <p>Create recurring monthly allocation targets like tuition, reserve funds, or maintenance.</p>
          </div>
        `;
        return;
      }

      container.innerHTML = plans.map(p => `
        <div class="card" style="margin-bottom: 12px;">
          <div class="card-header">
            <div>
              <strong>${this.escapeHTML(p.name)}</strong>
              ${p.isCompleted ? '<span class="badge badge-income" style="margin-left: 8px;">Target Met</span>' : ''}
            </div>
            ${p.active ? `<button class="btn btn-secondary quick-alloc-plan-btn" data-plan-id="${p.id}" style="font-size: 11px; padding: 2px 8px;">Allocate Money</button>` : '<span class="badge badge-adjustment">Archived</span>'}
            <button class="btn btn-ghost edit-plan-btn" data-plan-id="${p.id}" style="font-size: 11px; padding: 2px 8px;">Edit</button>
            <button class="btn btn-ghost delete-plan-btn" data-plan-id="${p.id}" style="color: var(--danger); font-size: 11px; padding: 2px 8px;">Delete</button>
          </div>
          <div class="progress-bar-bg">
            <div class="progress-bar-fill ${p.isCompleted ? 'success' : ''}" style="width: ${Math.min(100, p.percentage)}%;"></div>
          </div>
          <div style="display: flex; justify-content: space-between; font-size: 12px; margin-top: 4px;">
            <span>Allocated this month: <strong>${window.CashbookConfig.formatCurrency(p.actualAllocated)}</strong></span>
            <span>Target: <strong>${window.CashbookConfig.formatCurrency(p.monthlyTarget)}</strong> (${p.percentage.toFixed(1)}%)</span>
          </div>
          <div class="form-help" style="margin-top: 6px;">
            Remaining to allocate: ${window.CashbookConfig.formatCurrency(p.remaining)}
          </div>
        </div>
      `).join('');

      container.querySelectorAll('.quick-alloc-plan-btn').forEach(btn => {
        btn.addEventListener('click', (e) => {
          const planId = e.currentTarget.getAttribute('data-plan-id');
          this.openAddTransactionModal('transfer', { savingPlanId: planId });
        });
      });
      container.querySelectorAll('.edit-plan-btn').forEach(btn => btn.addEventListener('click', () => {
        const p = plans.find(x => x.id === btn.dataset.planId); if (!p) return;
        document.getElementById('sp-edit-id').value = p.id; document.getElementById('sp-name').value = p.name;
        document.getElementById('sp-monthly-target').value = p.monthlyTarget; document.getElementById('sp-start-date').value = p.startDate || '';
        document.getElementById('sp-remark').value = p.remark || ''; document.getElementById('sp-modal-title').textContent = 'Edit Saving Plan'; this.openModal('modal-saving-plan');
      }));
      container.querySelectorAll('.delete-plan-btn').forEach(btn => btn.addEventListener('click', async () => {
        if (!confirm('Delete this saving plan? Plans with linked transfers will be archived to preserve history.')) return;
        try { const result = await window.CashbookPlans.removeSavingPlan(btn.dataset.planId); alert(result.message); await this.refreshAll(); } catch (err) { alert('Error: ' + err.message); }
      }));
    }

    renderSavingsGoalsSub(data) {
      const container = document.getElementById('savings-goals-list');
      const goals = window.CashbookCalculations.calculateSavingsGoalsProgress(data.savingsGoals, data.transactions);

      if (goals.length === 0) {
        container.innerHTML = `
          <div class="empty-state">
            <span class="material-icons">emoji_events</span>
            <h3>No Savings Goals</h3>
            <p>Set up targets for specific accumulation goals like gadgets, trips, or emergency buffers.</p>
          </div>
        `;
        return;
      }

      container.innerHTML = goals.map(g => `
        <div class="card" style="margin-bottom: 12px;">
          <div class="card-header">
            <div>
              <strong>${this.escapeHTML(g.name)}</strong>
              ${g.isReached ? '<span class="badge badge-income" style="margin-left: 8px;">Reached!</span>' : ''}
            </div>
            ${g.active ? `<button class="btn btn-secondary quick-alloc-goal-btn" data-goal-id="${g.id}" style="font-size: 11px; padding: 2px 8px;">Contribute</button>` : '<span class="badge badge-adjustment">Archived</span>'}
            <button class="btn btn-ghost edit-goal-btn" data-goal-id="${g.id}" style="font-size: 11px; padding: 2px 8px;">Edit</button>
            <button class="btn btn-ghost delete-goal-btn" data-goal-id="${g.id}" style="color: var(--danger); font-size: 11px; padding: 2px 8px;">Delete</button>
          </div>
          <div class="progress-bar-bg">
            <div class="progress-bar-fill ${g.isReached ? 'success' : ''}" style="width: ${Math.min(100, g.percentage)}%;"></div>
          </div>
          <div style="display: flex; justify-content: space-between; font-size: 12px; margin-top: 4px;">
            <span>Accumulated: <strong>${window.CashbookConfig.formatCurrency(g.saved)}</strong></span>
            <span>Target: <strong>${window.CashbookConfig.formatCurrency(g.targetAmount)}</strong> (${g.percentage.toFixed(1)}%)</span>
          </div>
          <div class="form-help" style="margin-top: 6px;">
            Remaining: ${window.CashbookConfig.formatCurrency(g.remaining)}
            ${g.targetDate ? `&bull; Target date: ${window.CashbookConfig.formatDate(g.targetDate)}` : ''}
            ${g.requiredMonthlyRate ? `&bull; Required: ~${window.CashbookConfig.formatCurrency(g.requiredMonthlyRate)}/mo` : ''}
          </div>
        </div>
      `).join('');

      container.querySelectorAll('.quick-alloc-goal-btn').forEach(btn => {
        btn.addEventListener('click', (e) => {
          const goalId = e.currentTarget.getAttribute('data-goal-id');
          this.openAddTransactionModal('transfer', { savingsGoalId: goalId });
        });
      });
      container.querySelectorAll('.edit-goal-btn').forEach(btn => btn.addEventListener('click', () => {
        const g = goals.find(x => x.id === btn.dataset.goalId); if (!g) return;
        document.getElementById('goal-edit-id').value = g.id; document.getElementById('goal-name').value = g.name;
        document.getElementById('goal-target-amount').value = g.targetAmount; document.getElementById('goal-target-date').value = g.targetDate || '';
        document.getElementById('goal-remark').value = g.remark || ''; document.getElementById('goal-modal-title').textContent = 'Edit Savings Goal'; this.openModal('modal-savings-goal');
      }));
      container.querySelectorAll('.delete-goal-btn').forEach(btn => btn.addEventListener('click', async () => {
        if (!confirm('Delete this savings goal? Goals with linked transfers will be archived to preserve history.')) return;
        try { const result = await window.CashbookPlans.removeSavingsGoal(btn.dataset.goalId); alert(result.message); await this.refreshAll(); } catch (err) { alert('Error: ' + err.message); }
      }));
    }

    renderSpendingLimitsSub(data) {
      const container = document.getElementById('spending-limits-list');
      const todayISO = window.CashbookConfig.getTodayISO();
      const currentMonth = todayISO.substring(0, 7);

      const limits = window.CashbookCalculations.calculateBudgetUsage(data.spendingLimits, data.transactions, data.categories, currentMonth);

      if (limits.length === 0) {
        container.innerHTML = `
          <div class="empty-state">
            <span class="material-icons">account_balance_wallet</span>
            <h3>No Spending Limits</h3>
            <p>Define monthly limits for categories like Outside Food, Entertainment, or Shopping to prevent overspending.</p>
          </div>
        `;
        return;
      }

      container.innerHTML = limits.map(l => `
        <div class="card" style="margin-bottom: 12px;">
          <div class="card-header">
            <div>
              <strong>${this.escapeHTML(l.categoryName)}</strong>
              ${l.isOverBudget ? '<span class="badge badge-expense" style="margin-left: 8px;">Over Budget</span>' : ''}
            </div>
            <div style="display:flex; gap:6px;">
              <button class="btn btn-secondary edit-limit-btn" data-limit-id="${l.id}" style="font-size:11px;">Edit</button>
              <button class="btn btn-ghost delete-limit-btn" data-limit-id="${l.id}" style="color: var(--danger); font-size: 11px;">Delete</button>
            </div>
          </div>
          <div class="progress-bar-bg">
            <div class="progress-bar-fill ${l.isOverBudget ? 'danger' : (l.percentage > 80 ? 'warning' : 'success')}" style="width: ${Math.min(100, l.percentage)}%;"></div>
          </div>
          <div style="display: flex; justify-content: space-between; font-size: 12px; margin-top: 4px;">
            <span>Spent: <strong>${window.CashbookConfig.formatCurrency(l.spent)}</strong></span>
            <span>Limit: <strong>${window.CashbookConfig.formatCurrency(l.limitAmount)}</strong> (${l.percentage.toFixed(1)}%)</span>
          </div>
          <div class="form-help" style="margin-top: 6px;">
            ${l.isOverBudget ? `Over limit by ${window.CashbookConfig.formatCurrency(l.overLimit)}` : `Remaining: ${window.CashbookConfig.formatCurrency(l.remaining)}`}
            &bull; Pace: ${l.paceDifference > 0 ? '+' + window.CashbookConfig.formatCurrency(l.paceDifference) + ' faster' : 'within target'}
          </div>
        </div>
      `).join('');

      container.querySelectorAll('.delete-limit-btn').forEach(btn => {
        btn.addEventListener('click', async (e) => {
          const limitId = e.currentTarget.getAttribute('data-limit-id');
          if (!confirm('Stop this spending limit? Previous month reporting will be preserved.')) return;
          try { const result = await window.CashbookPlans.removeSpendingLimit(limitId); alert(result.message); await this.refreshAll(); } catch (err) { alert('Error: ' + err.message); }
        });
      });
      container.querySelectorAll('.edit-limit-btn').forEach(btn => btn.addEventListener('click', () => {
        const l = limits.find(x => x.id === btn.dataset.limitId); if (!l) return;
        const cats = this.cachedData.categories.filter(c => c.type === 'expense' && (c.active || c.id === l.categoryId));
        document.getElementById('limit-category').innerHTML = cats.map(c => `<option value="${c.id}">${this.escapeHTML(c.name)}</option>`).join('');
        document.getElementById('limit-edit-id').value = l.id; document.getElementById('limit-category').value = l.categoryId;
        document.getElementById('limit-amount').value = l.limitAmount;
        const nextMonth = new Date(`${currentMonth}-01T00:00:00`); nextMonth.setMonth(nextMonth.getMonth() + 1);
        const afterExisting = new Date(`${l.startDate}T00:00:00`); afterExisting.setMonth(afterExisting.getMonth() + 1);
        if (afterExisting > nextMonth) nextMonth.setTime(afterExisting.getTime());
        document.getElementById('limit-start-date').value = `${nextMonth.getFullYear()}-${String(nextMonth.getMonth() + 1).padStart(2, '0')}-01`;
        document.getElementById('limit-modal-title').textContent = 'Edit Spending Limit'; this.openModal('modal-spending-limit');
      }));
    }

    renderRecurringRulesSub(data) {
      const container = document.getElementById('recurring-rules-list');
      const rules = data.recurringRules;

      if (rules.length === 0) {
        container.innerHTML = `
          <div class="empty-state">
            <span class="material-icons">update</span>
            <h3>No Recurring Rules</h3>
            <p>Set expectations for regular income (stipend) or expenses (rent, subscriptions).</p>
          </div>
        `;
        return;
      }

      container.innerHTML = rules.map(r => `
        <div class="card" style="margin-bottom: 12px;">
          <div class="card-header">
            <div>
              <strong>${this.escapeHTML(r.name)}</strong>
              <span class="badge ${r.type === 'income' ? 'badge-income' : 'badge-expense'}" style="margin-left: 8px;">${r.type}</span>
              <span class="badge badge-adjustment" style="margin-left: 4px;">${r.frequency}</span>
            </div>
            <div style="display: flex; gap: 6px;">
              <button class="btn btn-secondary quick-trigger-rule-btn" data-rule-id="${r.id}" style="font-size: 11px; padding: 2px 8px;">
                Record Now
              </button>
              <button class="btn btn-secondary edit-rule-btn" data-rule-id="${r.id}" style="font-size: 11px; padding: 2px 8px;">Edit</button>
              <button class="btn btn-ghost delete-rule-btn" data-rule-id="${r.id}" style="color: var(--danger); font-size: 11px;">
                Delete
              </button>
            </div>
          </div>
          <div style="font-size: 13px; margin: 4px 0;">
            Expected Amount: <strong>${window.CashbookConfig.formatCurrency(r.amount)}</strong>
          </div>
          <div class="form-help">
            Next expected occurrence: <strong>${window.CashbookConfig.formatDate(r.nextOccurrence)}</strong>
            ${r.endDate ? `&bull; Ends: ${window.CashbookConfig.formatDate(r.endDate)}` : ''}
          </div>
        </div>
      `).join('');

      container.querySelectorAll('.quick-trigger-rule-btn').forEach(btn => {
        btn.addEventListener('click', (e) => {
          const ruleId = e.currentTarget.getAttribute('data-rule-id');
          const rule = rules.find(r => r.id === ruleId);
          if (rule) {
            this.openAddTransactionModal(rule.type, {
              amount: rule.amount,
              accountId: rule.accountId,
              categoryId: rule.categoryId,
              date: window.CashbookConfig.getTodayISO(),
              recurringRuleId: rule.id,
              remark: `Recurring: ${rule.name}`
            });
          }
        });
      });

      container.querySelectorAll('.delete-rule-btn').forEach(btn => {
        btn.addEventListener('click', async (e) => {
          const ruleId = e.currentTarget.getAttribute('data-rule-id');
          if (!confirm('Delete this recurring rule? Existing transactions will remain unchanged.')) return;
          try { await window.CashbookRecurring.deleteRule(ruleId); await this.refreshAll(); } catch (err) { alert('Error: ' + err.message); }
        });
      });
      container.querySelectorAll('.edit-rule-btn').forEach(btn => btn.addEventListener('click', () => {
        const r = rules.find(x => x.id === btn.dataset.ruleId); if (!r) return;
        document.getElementById('rec-edit-id').value = r.id; document.getElementById('rec-name').value = r.name;
        document.getElementById('rec-type').value = r.type; document.getElementById('rec-amount').value = r.amount;
        const accounts = this.orderByPreference(this.cachedData.accounts.filter(a => a.active || a.id === r.accountId), 'accountOrder');
        document.getElementById('rec-account').innerHTML = accounts.map(a => `<option value="${a.id}">${this.escapeHTML(a.name)}</option>`).join('');
        const cats = this.orderByPreference(this.cachedData.categories.filter(c => c.active || c.id === r.categoryId), 'categoryOrder');
        document.getElementById('rec-category').innerHTML = cats.map(c => `<option value="${c.id}">${this.escapeHTML(c.name)} (${c.type})</option>`).join('');
        document.getElementById('rec-account').value = r.accountId || ''; document.getElementById('rec-category').value = r.categoryId || '';
        document.getElementById('rec-frequency').value = r.frequency; document.getElementById('rec-start-date').value = r.startDate;
        document.getElementById('rec-modal-title').textContent = 'Edit Recurring Rule'; this.openModal('modal-recurring');
      }));
    }

    renderDebtsSub(data) {
      const container = document.getElementById('debts-list');
      const calculatedDebts = data.calculatedDebts;

      if (calculatedDebts.length === 0) {
        container.innerHTML = `
          <div class="empty-state">
            <span class="material-icons">handshake</span>
            <h3>No Debts or Loans</h3>
            <p>Track money you lent to friends (receivables) or money you borrowed (payables).</p>
          </div>
        `;
        return;
      }

      container.innerHTML = calculatedDebts.map(d => {
        const isLent = d.direction === 'lent';
        const isSettled = d.derivedStatus === 'settled';

        return `
          <div class="card" style="margin-bottom: 12px; ${isSettled ? 'opacity: 0.75;' : ''}">
            <div class="card-header">
              <div>
                <strong>${this.escapeHTML(d.person)}</strong>
                <span class="badge ${isLent ? 'badge-income' : 'badge-expense'}" style="margin-left: 8px;">
                  ${isLent ? 'Money Lent (Receivable)' : 'Money Borrowed (Payable)'}
                </span>
                ${isSettled ? `<span class="badge badge-adjustment" style="margin-left: 4px;">Settled (${d.settlementReason || 'paid'})</span>` : ''}
              </div>
              <div style="display: flex; gap: 6px;">
                <button class="btn btn-secondary edit-debt-btn" data-debt-id="${d.id}" style="font-size: 11px; padding: 2px 8px;">Edit</button>
                <button class="btn btn-ghost delete-debt-btn" data-debt-id="${d.id}" style="color:var(--danger); font-size:11px; padding:2px 8px;">Delete</button>
                ${!isSettled ? `
                  <button class="btn btn-primary record-debt-repay-btn" data-debt-id="${d.id}" style="font-size: 11px; padding: 2px 8px;">
                    ${isLent ? 'Repayment Received' : 'Make Repayment'}
                  </button>
                  <button class="btn btn-secondary settle-debt-manual-btn" data-debt-id="${d.id}" style="font-size: 11px; padding: 2px 8px;">
                    Settle
                  </button>
                ` : `
                  <button class="btn btn-secondary reopen-debt-btn" data-debt-id="${d.id}" style="font-size: 11px; padding: 2px 8px;">
                    Reopen
                  </button>
                `}
              </div>
            </div>

            <div style="display: grid; grid-template-columns: repeat(auto-fit, minmax(130px, 1fr)); gap: 8px; margin: 8px 0; font-size: 12px;">
              <div>Principal: <strong>${window.CashbookConfig.formatCurrency(d.principal)}</strong></div>
              <div>Repaid: <strong>${window.CashbookConfig.formatCurrency(d.totalRepaid)}</strong></div>
              <div>Outstanding: <strong class="${isSettled ? '' : 'negative'}">${window.CashbookConfig.formatCurrency(d.outstanding)}</strong></div>
            </div>

            <div class="form-help">
              Started: ${window.CashbookConfig.formatDate(d.startDate)}
              ${d.remark ? `&bull; ${this.escapeHTML(d.remark)}` : ''}
              ${d.settlementNote ? `&bull; Settlement note: ${this.escapeHTML(d.settlementNote)}` : ''}
            </div>
          </div>
        `;
      }).join('');

      container.querySelectorAll('.record-debt-repay-btn').forEach(btn => {
        btn.addEventListener('click', (e) => {
          const debtId = e.currentTarget.getAttribute('data-debt-id');
          this.openDebtRepaymentModal(debtId);
        });
      });

      container.querySelectorAll('.settle-debt-manual-btn').forEach(btn => {
        btn.addEventListener('click', (e) => {
          const debtId = e.currentTarget.getAttribute('data-debt-id');
          this.openSettleDebtModal(debtId);
        });
      });

      container.querySelectorAll('.reopen-debt-btn').forEach(btn => {
        btn.addEventListener('click', async (e) => {
          const debtId = e.currentTarget.getAttribute('data-debt-id');
          await window.CashbookDebts.reopenDebt(debtId);
          await this.refreshAll();
        });
      });
      container.querySelectorAll('.edit-debt-btn').forEach(btn => btn.addEventListener('click', () => {
        const d = calculatedDebts.find(x => x.id === btn.dataset.debtId); if (!d) return;
        document.getElementById('edit-debt-id').value = d.id; document.getElementById('edit-debt-person').value = d.person;
        document.getElementById('edit-debt-principal').value = d.principal; document.getElementById('edit-debt-date').value = d.startDate;
        document.getElementById('edit-debt-remark').value = d.remark || ''; document.getElementById('edit-debt-direction').textContent = d.direction === 'lent' ? 'Money Lent (Receivable)' : 'Money Borrowed (Payable)';
        this.openModal('modal-debt-edit');
      }));
      container.querySelectorAll('.delete-debt-btn').forEach(btn => btn.addEventListener('click', async () => {
        const d = calculatedDebts.find(x => x.id === btn.dataset.debtId); if (!d) return;
        if (!confirm(`Delete the debt with ${d.person}, including its original transaction and ${d.totalRepaid ? 'all repayment transactions' : 'any linked records'}? Account balances will be recalculated.`)) return;
        try { await window.CashbookDebts.deleteDebt(d.id); await this.refreshAll(); } catch (err) { alert('Error: ' + err.message); }
      }));
    }

    // ==========================================
    // VIEW RENDERING: ADMIN
    // ==========================================
    renderAdminView() {
      const data = this.cachedData;

      switch (this.currentAdminSub) {
        case 'accounts':
          this.renderAdminAccounts(data);
          break;
        case 'retrospective':
          this.renderRetrospectiveAdmin(data);
          break;
        case 'categories':
          this.renderAdminCategories(data);
          break;
        case 'storage':
          this.renderAdminStorage();
          break;
        case 'settings':
          this.renderAdminSettings();
          break;
      }
    }

    renderAdminAccounts(data) {
      const tbody = document.querySelector('#admin-accounts-table tbody');
      if (!tbody) return;

      const orderedAccounts = this.orderByPreference(data.accounts, 'accountOrder');
      tbody.innerHTML = orderedAccounts.map((acc, index) => {
        const bal = data.accountBalances[acc.id] || { balance: 0, outstanding: 0 };
        const isCreditCard = acc.type === 'credit_card';

        const displayBal = isCreditCard
          ? `${window.CashbookConfig.formatCurrency(bal.outstanding)} (Outstanding)`
          : window.CashbookConfig.formatCurrency(bal.balance);

        const limitStr = isCreditCard ? window.CashbookConfig.formatCurrency(acc.creditLimit) : '&mdash;';

        return `
          <tr>
            <td><strong>${this.escapeHTML(acc.name)}</strong></td>
            <td><span class="badge ${isCreditCard ? 'badge-debt' : 'badge-adjustment'}">${acc.type}</span></td>
            <td>${displayBal}</td>
            <td>${limitStr}</td>
            <td><span class="badge ${acc.active ? 'badge-income' : 'badge-expense'}">${acc.active ? 'Active' : 'Archived'}</span></td>
            <td>
              <div style="display:flex;gap:6px;align-items:center;">
              <button class="btn btn-secondary reorder-item-btn" data-order-key="accountOrder" data-item-id="${acc.id}" data-direction="-1" ${index === 0 ? 'disabled' : ''} title="Move up">↑</button>
              <button class="btn btn-secondary reorder-item-btn" data-order-key="accountOrder" data-item-id="${acc.id}" data-direction="1" ${index === orderedAccounts.length - 1 ? 'disabled' : ''} title="Move down">↓</button>
              <button class="btn btn-secondary edit-account-btn" data-acc-id="${acc.id}" style="font-size: 11px; padding: 2px 6px;">Edit</button>
              <button class="btn btn-secondary toggle-account-archive-btn" data-acc-id="${acc.id}" style="font-size: 11px; padding: 2px 6px;">
                ${acc.active ? 'Archive' : 'Restore'}
              </button>
              </div>
            </td>
          </tr>
        `;
      }).join('');

      tbody.querySelectorAll('.toggle-account-archive-btn').forEach(btn => {
        btn.addEventListener('click', async (e) => {
          const accId = e.currentTarget.getAttribute('data-acc-id');
          const acc = data.accounts.find(a => a.id === accId);
          if (acc.active) {
            await window.CashbookAccounts.removeOrArchive(accId);
          } else {
            await window.CashbookAccounts.reactivate(accId);
          }
          await this.refreshAll();
        });
      });
      tbody.querySelectorAll('.edit-account-btn').forEach(btn => {
        btn.addEventListener('click', e => this.openEditAccountModal(e.currentTarget.getAttribute('data-acc-id')));
      });
      this.bindOrderingButtons(tbody, data.accounts);
    }

    openEditAccountModal(accountId) {
      const account = this.cachedData.accounts.find(a => a.id === accountId);
      if (!account) return;
      document.getElementById('account-edit-id').value = account.id;
      document.getElementById('account-modal-title').textContent = 'Edit Account';
      document.getElementById('acc-name').value = account.name;
      document.getElementById('acc-type').value = account.type;
      document.getElementById('acc-credit-limit').value = account.creditLimit || '';
      document.getElementById('acc-remark').value = account.remark || '';
      const opening = (this.cachedData.transactions || []).filter(tx => tx.accountId === accountId && tx.type === 'adjustment' &&
        (tx.openingBalance === true || tx.remark === 'Opening balance' || tx.remark === 'Opening negative balance'))
        .reduce((sum, tx) => sum + (Number.isFinite(Number(tx.balanceDelta)) ? Number(tx.balanceDelta) : (tx.remark === 'Opening negative balance' ? -Number(tx.amount) : Number(tx.amount))), 0);
      document.getElementById('acc-opening-balance').value = opening.toFixed(2);
      document.getElementById('acc-opening-balance-group').style.display = 'block';
      document.getElementById('acc-credit-limit-group').style.display = account.type === 'credit_card' ? 'block' : 'none';
      document.getElementById('acc-edit-type-help').style.display = 'block';
      this.openModal('modal-account');
    }

    renderRetrospectiveAdmin(data) {
      const accountSelect = document.getElementById('retro-account');
      const currentAccount = accountSelect.value;
      const eligibleAccounts = this.orderByPreference(data.accounts.filter(a => a.active && ['bank', 'cash'].includes(a.type)), 'accountOrder');
      accountSelect.innerHTML = eligibleAccounts.map(a => `<option value="${a.id}">${this.escapeHTML(a.name)} (${a.type})</option>`).join('');
      if (eligibleAccounts.some(a => a.id === currentAccount)) accountSelect.value = currentAccount;
      const selectedAccount = eligibleAccounts.find(a => a.id === accountSelect.value) || eligibleAccounts[0];
      if (selectedAccount) {
        accountSelect.value = selectedAccount.id;
        document.getElementById('retro-current-balance').value = (data.accountBalances[selectedAccount.id]?.balance || 0).toFixed(2);
      }
      const type = document.getElementById('retro-type').value || 'expense';
      const categories = this.orderByPreference(data.categories.filter(c => c.active && c.type === type), 'categoryOrder');
      const categorySelect = document.getElementById('retro-category');
      const selectedCategory = categorySelect.value;
      categorySelect.innerHTML = categories.map(c => `<option value="${c.id}">${this.escapeHTML(c.name)}</option>`).join('');
      if (categories.some(c => c.id === selectedCategory)) categorySelect.value = selectedCategory;
      document.getElementById('retro-date').value ||= window.CashbookConfig.getTodayISO();

    }

    renderAdminCategories(data) {
      const tbody = document.querySelector('#admin-categories-table tbody');
      if (!tbody) return;

      const catMap = new Map(data.categories.map(c => [c.id, c]));

      const orderedCategories = this.orderByPreference(data.categories, 'categoryOrder');
      tbody.innerHTML = orderedCategories.map((cat, index) => {
        const parentName = cat.parentId ? (catMap.get(cat.parentId)?.name || 'Unknown') : '&mdash;';

        return `
          <tr>
            <td><strong>${this.escapeHTML(cat.name)}</strong></td>
            <td><span class="badge ${cat.type === 'income' ? 'badge-income' : 'badge-expense'}">${cat.type}</span></td>
            <td>${this.escapeHTML(parentName)}</td>
            <td><span class="badge ${cat.active ? 'badge-income' : 'badge-expense'}">${cat.active ? 'Active' : 'Archived'}</span></td>
            <td>
              <button class="btn btn-secondary reorder-item-btn" data-order-key="categoryOrder" data-item-id="${cat.id}" data-direction="-1" ${index === 0 ? 'disabled' : ''} title="Move up">↑</button>
              <button class="btn btn-secondary reorder-item-btn" data-order-key="categoryOrder" data-item-id="${cat.id}" data-direction="1" ${index === orderedCategories.length - 1 ? 'disabled' : ''} title="Move down">↓</button>
              <button class="btn btn-secondary toggle-cat-archive-btn" data-cat-id="${cat.id}" style="font-size: 11px; padding: 2px 6px;">
                ${cat.active ? 'Archive' : 'Restore'}
              </button>
            </td>
          </tr>
        `;
      }).join('');

      tbody.querySelectorAll('.toggle-cat-archive-btn').forEach(btn => {
        btn.addEventListener('click', async (e) => {
          const catId = e.currentTarget.getAttribute('data-cat-id');
          const cat = data.categories.find(c => c.id === catId);
          if (cat.active) {
            await window.CashbookCategories.removeOrArchive(catId);
          } else {
            await window.CashbookCategories.reactivate(catId);
          }
          await this.refreshAll();
        });
      });
      this.bindOrderingButtons(tbody, data.categories);
    }

    orderByPreference(items, key) {
      const order = window.CashbookConfig.get(key) || [];
      const positions = new Map(order.map((id, i) => [id, i]));
      return [...items].sort((a, b) => (positions.get(a.id) ?? Number.MAX_SAFE_INTEGER) - (positions.get(b.id) ?? Number.MAX_SAFE_INTEGER));
    }

    bindOrderingButtons(container, items) {
      container.querySelectorAll('.reorder-item-btn').forEach(btn => btn.addEventListener('click', async e => {
        const { orderKey, itemId, direction } = e.currentTarget.dataset;
        const ordered = this.orderByPreference(items, orderKey);
        const from = ordered.findIndex(item => item.id === itemId);
        const to = from + Number(direction);
        if (from < 0 || to < 0 || to >= ordered.length) return;
        [ordered[from], ordered[to]] = [ordered[to], ordered[from]];
        window.CashbookConfig.set(orderKey, ordered.map(item => item.id));
        await this.refreshAll();
      }));
    }

    async renderAdminStorage() {
      const stats = await window.CashbookStorage.getStorageStats();
      document.getElementById('storage-used-val').textContent = `${stats.usageMB} MB`;
      document.getElementById('storage-quota-sub').textContent = `of ~${stats.quotaMB} MB Quota`;
      document.getElementById('storage-pct-val').textContent = `${stats.percentage.toFixed(1)}%`;
      document.getElementById('storage-tx-count-val').textContent = stats.transactionCount;
      document.getElementById('storage-persist-val').textContent = stats.isPersisted ? 'Persisted' : 'Standard';

      const fill = document.getElementById('storage-meter-fill');
      fill.style.width = `${Math.min(100, stats.percentage)}%`;
      fill.className = `progress-bar-fill ${stats.percentage >= 90 ? 'danger' : (stats.percentage >= 80 ? 'warning' : 'success')}`;

      const runway = await window.CashbookStorage.estimateCapacityRunway();
      document.getElementById('storage-runway-text').textContent = runway.text;
    }

    renderAdminSettings() {
      const cfg = window.CashbookConfig;
      document.getElementById('setting-app-name').value = cfg.get('appName');
      document.getElementById('setting-app-icon').value = cfg.get('appIcon');
      document.getElementById('setting-currency-symbol').value = cfg.get('currency')?.symbol || '₹';
      document.getElementById('setting-date-format').value = cfg.get('dateFormat') || 'YYYY-MM-DD';
      document.getElementById('setting-storage-warning').value = cfg.get('storageWarningThreshold') || 80;
      document.getElementById('setting-backup-days').value = cfg.get('backupReminderDays') || 30;
    }

    // ==========================================
    // MODAL DIALOGS & FORMS
    // ==========================================
    openModal(modalId) {
      const modal = document.getElementById(modalId);
      if (modal) modal.classList.add('active');
    }

    closeModal(modalElOrId) {
      const el = typeof modalElOrId === 'string' ? document.getElementById(modalElOrId) : modalElOrId;
      if (el) el.classList.remove('active');
    }

    openAddTransactionModal(initialType = 'expense', prefill = null) {
      const modal = document.getElementById('modal-transaction');
      document.getElementById('tx-modal-title').textContent = 'Add Transaction';
      document.getElementById('tx-edit-id').value = '';

      // Set today's date
      document.getElementById('tx-date').value = prefill?.date || window.CashbookConfig.getTodayISO();
      document.getElementById('tx-amount').value = prefill?.amount || '';
      document.getElementById('tx-remark').value = prefill?.remark || '';
      document.getElementById('tx-consequence-box').style.display = 'none';

      // Switch to initial type tab
      this.switchTxModalType(initialType);
      this.populateTxModalDropdowns(prefill);

      this.updateTxPreview();
      this.openModal('modal-transaction');
    }

    openEditTransactionModal(txId) {
      const tx = this.cachedData.transactions.find(t => t.id === txId);
      if (!tx) return;
      if (tx.type === 'adjustment' && (tx.openingBalance === true || tx.remark === 'Opening balance' || tx.remark === 'Opening negative balance')) {
        this.openEditAccountModal(tx.accountId);
        return;
      }

      const modal = document.getElementById('modal-transaction');
      document.getElementById('tx-modal-title').textContent = 'Edit Transaction';
      document.getElementById('tx-edit-id').value = tx.id;
      document.getElementById('tx-date').value = tx.date;
      document.getElementById('tx-amount').value = tx.amount;
      document.getElementById('tx-remark').value = tx.remark || '';

      this.switchTxModalType(tx.type);
      this.populateTxModalDropdowns(tx);

      // Analyze consequences of editing
      window.CashbookTransactions.analyzeConsequences(tx.id).then(consequences => {
        const box = document.getElementById('tx-consequence-box');
        if (consequences.length > 0) {
          box.style.display = 'block';
          box.innerHTML = `<strong>Consequences of editing:</strong><ul style="margin-left: 16px;">${consequences.map(c => `<li>${c}</li>`).join('')}</ul>`;
        } else {
          box.style.display = 'none';
        }
      });

      this.updateTxPreview();
      this.openModal('modal-transaction');
    }

    switchTxModalType(type) {
      const normalizedType = ['debt_lend', 'debt_borrow', 'debt_repayment'].includes(type) ? 'debt' : type;

      document.querySelectorAll('#tx-type-tabs .seg-tab').forEach(t => {
        t.classList.toggle('active', t.getAttribute('data-tx-type') === normalizedType);
      });

      const standardGroup = document.getElementById('tx-group-standard');
      const transferGroup = document.getElementById('tx-group-transfer');
      const debtGroup = document.getElementById('tx-group-debt');

      standardGroup.style.display = (normalizedType === 'income' || normalizedType === 'expense') ? 'block' : 'none';
      transferGroup.style.display = (normalizedType === 'transfer') ? 'block' : 'none';
      debtGroup.style.display = (normalizedType === 'debt') ? 'block' : 'none';

      // Update category dropdown choices according to income/expense
      this.populateCategoriesDropdown(normalizedType);
      this.updateTxPreview();
    }

    populateTxModalDropdowns(prefill = null) {
      const data = this.cachedData;
      const accounts = this.orderByPreference(data.accounts.filter(a => a.active), 'accountOrder');

      // Accounts dropdowns
      const accSelect = document.getElementById('tx-account');
      const fromAccSelect = document.getElementById('tx-from-account');
      const toAccSelect = document.getElementById('tx-to-account');
      const debtAccSelect = document.getElementById('debt-account');
      const debtRepayAccSelect = document.getElementById('debt-repay-account');

      [accSelect, fromAccSelect, toAccSelect, debtAccSelect, debtRepayAccSelect].forEach(sel => {
        sel.innerHTML = accounts.map(a => `<option value="${a.id}">${a.name} (${a.type})</option>`).join('');
      });

      if (prefill?.accountId) accSelect.value = prefill.accountId;
      if (prefill?.fromAccountId) fromAccSelect.value = prefill.fromAccountId;
      if (prefill?.toAccountId) toAccSelect.value = prefill.toAccountId;

      // Saving plans dropdown
      const spSelect = document.getElementById('tx-saving-plan');
      spSelect.innerHTML = '<option value="">-- None --</option>' +
        data.savingPlans.filter(p => p.active).map(p => `<option value="${p.id}">${p.name}</option>`).join('');
      if (prefill?.savingPlanId) spSelect.value = prefill.savingPlanId;

      // Savings goals dropdown
      const sgSelect = document.getElementById('tx-savings-goal');
      sgSelect.innerHTML = '<option value="">-- None --</option>' +
        data.savingsGoals.filter(g => g.active).map(g => `<option value="${g.id}">${g.name}</option>`).join('');
      if (prefill?.savingsGoalId) sgSelect.value = prefill.savingsGoalId;

      // Existing debts dropdown
      const debtSelect = document.getElementById('debt-existing-select');
      debtSelect.innerHTML = data.debts.filter(d => d.status === 'active').map(d => `<option value="${d.id}">${d.person} (${d.direction})</option>`).join('');
      if (prefill?.debtId) debtSelect.value = prefill.debtId;
    }

    populateCategoriesDropdown(txType) {
      const catSelect = document.getElementById('tx-category');
      const cats = this.orderByPreference((this.cachedData.categories || []).filter(c => c.active && c.type === txType), 'categoryOrder');
      catSelect.innerHTML = cats.map(c => `<option value="${c.id}">${c.name}</option>`).join('');
    }

    updateTxPreview() {
      const activeTab = document.querySelector('#tx-type-tabs .seg-tab.active')?.getAttribute('data-tx-type') || 'expense';
      const amt = Number(document.getElementById('tx-amount').value) || 0;
      const formattedAmt = window.CashbookConfig.formatCurrency(amt);

      const summaryEl = document.getElementById('tx-preview-summary');
      const effectEl = document.getElementById('tx-preview-effect');

      if (activeTab === 'expense') {
        summaryEl.textContent = `Expense of ${formattedAmt}`;
        effectEl.textContent = 'Account balance will decrease; Net Worth will decrease.';
      } else if (activeTab === 'income') {
        summaryEl.textContent = `Income of ${formattedAmt}`;
        effectEl.textContent = 'Account balance will increase; Net Worth will increase.';
      } else if (activeTab === 'transfer') {
        summaryEl.textContent = `Transfer of ${formattedAmt}`;
        effectEl.textContent = 'Moves money between accounts. Does NOT count as income or expense.';
      } else if (activeTab === 'debt') {
        const debtAction = document.querySelector('#debt-action-tabs .seg-tab.active')?.getAttribute('data-debt-action') || 'lend_new';
        if (debtAction === 'lend_new') {
          summaryEl.textContent = `Lending ${formattedAmt}`;
          effectEl.textContent = 'Source account decreases; creates receivable asset. Net worth unchanged.';
        } else if (debtAction === 'borrow_new') {
          summaryEl.textContent = `Borrowing ${formattedAmt}`;
          effectEl.textContent = 'Destination account increases; creates liability payable. Net worth unchanged.';
        } else {
          summaryEl.textContent = `Debt Repayment of ${formattedAmt}`;
          effectEl.textContent = 'Settles outstanding debt. Does not count as income or expense.';
        }
      }
    }

    async handleTxFormSubmit(e) {
      e.preventDefault();
      const editId = document.getElementById('tx-edit-id').value;
      const date = document.getElementById('tx-date').value;
      const amount = Number(document.getElementById('tx-amount').value);
      const remark = document.getElementById('tx-remark').value;
      const activeTab = document.querySelector('#tx-type-tabs .seg-tab.active')?.getAttribute('data-tx-type');

      try {
        let txPayload = { date, amount, remark };

        if (activeTab === 'expense' || activeTab === 'income') {
          txPayload.type = activeTab;
          txPayload.accountId = document.getElementById('tx-account').value;
          txPayload.categoryId = document.getElementById('tx-category').value;
        } else if (activeTab === 'transfer') {
          txPayload.type = 'transfer';
          txPayload.fromAccountId = document.getElementById('tx-from-account').value;
          txPayload.toAccountId = document.getElementById('tx-to-account').value;
          txPayload.savingPlanId = document.getElementById('tx-saving-plan').value || null;
          txPayload.savingsGoalId = document.getElementById('tx-savings-goal').value || null;
        } else if (activeTab === 'debt') {
          const debtAction = document.querySelector('#debt-action-tabs .seg-tab.active').getAttribute('data-debt-action');

          if (debtAction === 'lend_new') {
            const person = document.getElementById('debt-person-input').value;
            const fromAccountId = document.getElementById('debt-account').value;
            const newDebt = await window.CashbookDebts.createDebt({ person, direction: 'lent', principal: amount, startDate: date }, { accountId: fromAccountId, remark });
            this.closeModal('modal-transaction');
            await this.refreshAll();
            return;
          } else if (debtAction === 'borrow_new') {
            const person = document.getElementById('debt-person-input').value;
            const toAccountId = document.getElementById('debt-account').value;
            const newDebt = await window.CashbookDebts.createDebt({ person, direction: 'borrowed', principal: amount, startDate: date }, { accountId: toAccountId, remark });
            this.closeModal('modal-transaction');
            await this.refreshAll();
            return;
          } else if (debtAction === 'repay') {
            const debtId = document.getElementById('debt-existing-select').value;
            const accountId = document.getElementById('debt-repay-account').value;
            await window.CashbookDebts.recordRepayment(debtId, { amount, date, accountId, remark });
            this.closeModal('modal-transaction');
            await this.refreshAll();
            return;
          }
        }

        if (editId) {
          await window.CashbookTransactions.update(editId, txPayload);
        } else {
          // If transaction was triggered from a recurring notification
          if (this.activeRecurringNotifId) {
            await window.CashbookNotifications.resolve(this.activeRecurringNotifId);
            this.activeRecurringNotifId = null;
          }
          await window.CashbookTransactions.create(txPayload);
        }

        this.closeModal('modal-transaction');
        await this.refreshAll();
      } catch (err) {
        alert('Validation error: ' + err.message);
      }
    }

    async handleRetrospectiveSubmit(e) {
      e.preventDefault();
      const type = document.getElementById('retro-type').value;
      try {
        await window.CashbookTransactions.createRetrospective({
          type,
          accountId: document.getElementById('retro-account').value,
          categoryId: document.getElementById('retro-category').value,
          date: document.getElementById('retro-date').value,
          amount: document.getElementById('retro-amount').value,
          remark: document.getElementById('retro-remark').value
        }, document.getElementById('retro-current-balance').value);
        document.getElementById('retro-amount').value = '';
        document.getElementById('retro-remark').value = '';
        document.getElementById('retro-date').value = window.CashbookConfig.getTodayISO();
        await this.refreshAll();
      } catch (err) {
        alert('Could not save retrospective entry: ' + err.message);
      }
    }

    confirmDeleteTransaction(txId) {
      window.CashbookTransactions.analyzeConsequences(txId, null).then(consequences => {
        const titleEl = document.getElementById('consequence-modal-title');
        const promptEl = document.getElementById('consequence-modal-prompt');
        const listEl = document.getElementById('consequence-list');
        const confirmBtn = document.getElementById('consequence-confirm-btn');

        titleEl.textContent = 'Delete Transaction';
        promptEl.textContent = 'Are you sure you want to permanently delete this financial record?';

        if (consequences.length > 0) {
          listEl.style.display = 'flex';
          listEl.innerHTML = `<strong>Financial Consequences:</strong><ul style="margin-left: 16px;">${consequences.map(c => `<li>${c}</li>`).join('')}</ul>`;
        } else {
          listEl.style.display = 'none';
        }

        confirmBtn.onclick = async () => {
          await window.CashbookTransactions.delete(txId);
          this.closeModal('modal-consequence-confirm');
          await this.refreshAll();
        };

        this.openModal('modal-consequence-confirm');
      });
    }

    openDebtRepaymentModal(debtId) {
      const debt = this.cachedData.debts.find(d => d.id === debtId);
      if (!debt) return;

      this.openAddTransactionModal('debt');
      document.querySelector('#debt-action-tabs [data-debt-action="repay"]').click();
      document.getElementById('debt-existing-select').value = debtId;
    }

    openSettleDebtModal(debtId) {
      document.getElementById('settle-debt-id').value = debtId;
      document.getElementById('settle-note').value = '';
      this.openModal('modal-debt-settle');
    }

    openSpendingLimitModal() {
      const catSelect = document.getElementById('limit-category');
      const cats = this.orderByPreference(this.cachedData.categories.filter(c => c.active && c.type === 'expense'), 'categoryOrder');
      catSelect.innerHTML = cats.map(c => `<option value="${c.id}">${c.name}</option>`).join('');
      document.getElementById('limit-edit-id').value = '';
      document.getElementById('limit-modal-title').textContent = 'Set Spending Limit (Budget)';
      document.getElementById('limit-amount').value = '';
      document.getElementById('limit-start-date').value = `${window.CashbookConfig.getTodayISO().substring(0, 7)}-01`;
      this.openModal('modal-spending-limit');
    }

    // ==========================================
    // FIRST-TIME SETUP WIZARD
    // ==========================================
    openSetupWizard() {
      this.wizardStep = 1;
      this.showWizardStep(1);
      this.openModal('modal-setup-wizard');
    }

    showWizardStep(stepNum) {
      this.wizardStep = stepNum;
      document.querySelectorAll('.wizard-step').forEach((s, idx) => {
        s.classList.toggle('active', idx + 1 === stepNum);
      });
      document.querySelectorAll('.wizard-dot').forEach((d, idx) => {
        d.classList.toggle('active', idx + 1 === stepNum);
      });
    }

    async completeSetupWizard() {
      try {
        const currencySym = document.getElementById('wizard-currency-select').value;
        const dateFormat = document.getElementById('wizard-date-select').value;

        window.CashbookConfig.update({
          currency: { code: 'CUR', symbol: currencySym, placement: 'before' },
          dateFormat
        });

        // Create Accounts
        const bankName = document.getElementById('wizard-bank-name').value || 'SBI Bank';
        const bankBal = Number(document.getElementById('wizard-bank-bal').value) || 0;
        await window.CashbookAccounts.createAccount({ name: bankName, type: 'bank' }, bankBal);

        const cashName = document.getElementById('wizard-cash-name').value || 'Cash in Hand';
        const cashBal = Number(document.getElementById('wizard-cash-bal').value) || 0;
        await window.CashbookAccounts.createAccount({ name: cashName, type: 'cash' }, cashBal);

        const cardName = document.getElementById('wizard-card-name').value || 'SBI Elite';
        const cardLimit = Number(document.getElementById('wizard-card-limit').value) || 0;
        await window.CashbookAccounts.createAccount({ name: cardName, type: 'credit_card', creditLimit: cardLimit });

        // Create Starter Categories
        const starters = window.CashbookCategories.getStarterCategories();
        for (const cat of starters) {
          await window.CashbookCategories.createCategory(cat);
        }

        this.closeModal('modal-setup-wizard');
        await this.refreshAll();
        alert('Welcome to Cashbook! Your setup is complete and all records are stored safely in IndexedDB.');
      } catch (err) {
        alert('Setup failed: ' + err.message);
      }
    }

    // ==========================================
    // EVENT BINDINGS
    // ==========================================
    bindEvents() {
      // Primary Navigation Tabs
      document.querySelectorAll('.app-nav .nav-tab').forEach(tab => {
        tab.addEventListener('click', (e) => {
          const view = e.currentTarget.getAttribute('data-view');
          this.switchView(view);
        });
      });

      // Brand Logo click -> Analytics
      document.getElementById('brand-logo-btn')?.addEventListener('click', () => {
        this.switchView('analytics');
      });

      // Notifications Bell -> Notifications
      document.getElementById('header-notif-btn')?.addEventListener('click', () => {
        this.switchView('notifications');
      });

      // Theme toggle
      document.getElementById('header-theme-btn')?.addEventListener('click', () => {
        const curr = window.CashbookConfig.get('theme') || 'system';
        const next = (curr === 'dark' || (curr === 'system' && window.matchMedia('(prefers-color-scheme: dark)').matches)) ? 'light' : 'dark';
        window.CashbookConfig.set('theme', next);
      });

      // Persistent "+" button (Header & FAB)
      document.getElementById('header-add-tx-btn')?.addEventListener('click', () => this.openAddTransactionModal());
      document.getElementById('global-fab-btn')?.addEventListener('click', () => this.openAddTransactionModal());
      document.getElementById('tx-view-add-btn')?.addEventListener('click', () => this.openAddTransactionModal());

      // Period Filter Buttons
      document.querySelectorAll('.period-filter-bar .period-btn').forEach(btn => {
        btn.addEventListener('click', (e) => {
          document.querySelectorAll('.period-filter-bar .period-btn').forEach(b => b.classList.remove('active'));
          e.currentTarget.classList.add('active');
          this.activePeriod = e.currentTarget.getAttribute('data-period');

          const customControls = document.getElementById('custom-date-controls');
          if (this.activePeriod === 'custom') {
            customControls.classList.add('active');
          } else {
            customControls.classList.remove('active');
            this.renderAnalyticsView();
          }
        });
      });

      document.getElementById('apply-custom-dates-btn')?.addEventListener('click', () => {
        this.renderAnalyticsView();
      });

      // Toggle Cumulative Chart
      document.getElementById('toggle-cumulative-btn')?.addEventListener('click', () => {
        window.CashbookAnalytics.showCumulativeChart = !window.CashbookAnalytics.showCumulativeChart;
        this.renderAnalyticsView();
      });

      // Transaction filters
      document.getElementById('tx-search-input')?.addEventListener('input', () => this.renderTransactionsView());
      document.getElementById('tx-filter-type')?.addEventListener('change', () => this.renderTransactionsView());
      document.getElementById('tx-filter-account')?.addEventListener('change', () => this.renderTransactionsView());
      document.getElementById('tx-filter-category')?.addEventListener('change', () => this.renderTransactionsView());

      // Transaction CSV export
      document.getElementById('export-tx-csv-btn')?.addEventListener('click', () => window.CashbookCSV.exportTransactionsToCSV());
      document.getElementById('admin-csv-export-btn')?.addEventListener('click', () => window.CashbookCSV.exportTransactionsToCSV());

      // Notifications inbox tabs
      document.querySelectorAll('#view-notifications .seg-tab').forEach(tab => {
        tab.addEventListener('click', (e) => {
          document.querySelectorAll('#view-notifications .seg-tab').forEach(t => t.classList.remove('active'));
          e.currentTarget.classList.add('active');
          this.notifFilter = e.currentTarget.getAttribute('data-notif-filter');
          this.renderNotificationsView();
        });
      });

      // Plans subtabs
      document.querySelectorAll('#view-plans .sub-tab').forEach(tab => {
        tab.addEventListener('click', (e) => {
          this.switchPlansSub(e.currentTarget.getAttribute('data-plans-sub'));
        });
      });

      // Admin subtabs
      document.querySelectorAll('#view-admin .sub-tab').forEach(tab => {
        tab.addEventListener('click', (e) => {
          this.switchAdminSub(e.currentTarget.getAttribute('data-admin-sub'));
        });
      });

      // Modals close button
      document.querySelectorAll('.close-modal-btn').forEach(btn => {
        btn.addEventListener('click', (e) => {
          const overlay = e.currentTarget.closest('.modal-overlay');
          if (overlay) this.closeModal(overlay);
        });
      });

      // Transaction form submit
      document.getElementById('tx-form')?.addEventListener('submit', (e) => this.handleTxFormSubmit(e));

      document.getElementById('retrospective-form')?.addEventListener('submit', (e) => this.handleRetrospectiveSubmit(e));
      document.getElementById('retro-account')?.addEventListener('change', () => {
        const accountId = document.getElementById('retro-account').value;
        const balance = this.cachedData.accountBalances?.[accountId]?.balance || 0;
        document.getElementById('retro-current-balance').value = Number(balance).toFixed(2);
      });
      document.getElementById('retro-type')?.addEventListener('change', () => this.renderRetrospectiveAdmin(this.cachedData));

      // Transaction type tabs inside modal
      document.querySelectorAll('#tx-type-tabs .seg-tab').forEach(tab => {
        tab.addEventListener('click', (e) => {
          this.switchTxModalType(e.currentTarget.getAttribute('data-tx-type'));
        });
      });

      // Debt action tabs inside modal
      document.querySelectorAll('#debt-action-tabs .seg-tab').forEach(tab => {
        tab.addEventListener('click', (e) => {
          document.querySelectorAll('#debt-action-tabs .seg-tab').forEach(t => t.classList.remove('active'));
          e.currentTarget.classList.add('active');
          const action = e.currentTarget.getAttribute('data-debt-action');
          document.getElementById('debt-fields-new').style.display = (action === 'lend_new' || action === 'borrow_new') ? 'block' : 'none';
          document.getElementById('debt-fields-repay').style.display = (action === 'repay') ? 'block' : 'none';
          this.updateTxPreview();
        });
      });

      document.getElementById('tx-amount')?.addEventListener('input', () => this.updateTxPreview());

      // Plans: Add buttons
      document.getElementById('add-saving-plan-btn')?.addEventListener('click', () => {
        document.getElementById('sp-edit-id').value = '';
        document.getElementById('sp-name').value = '';
        document.getElementById('sp-monthly-target').value = '';
        document.getElementById('sp-remark').value = '';
        document.getElementById('sp-start-date').value = window.CashbookConfig.getTodayISO();
        document.getElementById('sp-modal-title').textContent = 'New Saving Plan';
        this.openModal('modal-saving-plan');
      });

      document.getElementById('saving-plan-form')?.addEventListener('submit', async (e) => {
        e.preventDefault();
        try {
          const data = {
            name: document.getElementById('sp-name').value,
            monthlyTarget: document.getElementById('sp-monthly-target').value,
            startDate: document.getElementById('sp-start-date').value,
            remark: document.getElementById('sp-remark').value
          };
          const id = document.getElementById('sp-edit-id').value;
          if (id) await window.CashbookPlans.updateSavingPlan(id, data); else await window.CashbookPlans.createSavingPlan(data);
          this.closeModal('modal-saving-plan');
          await this.refreshAll();
        } catch (err) {
          alert('Error: ' + err.message);
        }
      });

      document.getElementById('add-savings-goal-btn')?.addEventListener('click', () => {
        document.getElementById('goal-edit-id').value = '';
        document.getElementById('goal-name').value = '';
        document.getElementById('goal-target-amount').value = '';
        document.getElementById('goal-target-date').value = '';
        document.getElementById('goal-remark').value = '';
        document.getElementById('goal-modal-title').textContent = 'New Savings Goal';
        this.openModal('modal-savings-goal');
      });

      document.getElementById('savings-goal-form')?.addEventListener('submit', async (e) => {
        e.preventDefault();
        try {
          const data = {
            name: document.getElementById('goal-name').value,
            targetAmount: document.getElementById('goal-target-amount').value,
            targetDate: document.getElementById('goal-target-date').value,
            remark: document.getElementById('goal-remark').value
          };
          const id = document.getElementById('goal-edit-id').value;
          if (id) await window.CashbookPlans.updateSavingsGoal(id, data); else await window.CashbookPlans.createSavingsGoal(data);
          this.closeModal('modal-savings-goal');
          await this.refreshAll();
        } catch (err) {
          alert('Error: ' + err.message);
        }
      });

      document.getElementById('add-spending-limit-btn')?.addEventListener('click', () => this.openSpendingLimitModal());

      document.getElementById('spending-limit-form')?.addEventListener('submit', async (e) => {
        e.preventDefault();
        try {
          const data = {
            categoryId: document.getElementById('limit-category').value,
            amount: document.getElementById('limit-amount').value,
            startDate: document.getElementById('limit-start-date').value
          };
          const id = document.getElementById('limit-edit-id').value;
          if (id) await window.CashbookPlans.reviseSpendingLimit(id, data); else await window.CashbookPlans.createSpendingLimit(data);
          this.closeModal('modal-spending-limit');
          await this.refreshAll();
        } catch (err) {
          alert('Error: ' + err.message);
        }
      });

      document.getElementById('add-recurring-rule-btn')?.addEventListener('click', () => {
        document.getElementById('rec-edit-id').value = '';
        document.getElementById('rec-name').value = '';
        document.getElementById('rec-amount').value = '';
        document.getElementById('rec-start-date').value = window.CashbookConfig.getTodayISO();
        document.getElementById('rec-modal-title').textContent = 'New Recurring Rule';

        const accSelect = document.getElementById('rec-account');
        accSelect.innerHTML = this.orderByPreference(this.cachedData.accounts.filter(a => a.active), 'accountOrder').map(a => `<option value="${a.id}">${a.name}</option>`).join('');

        const catSelect = document.getElementById('rec-category');
        catSelect.innerHTML = this.orderByPreference(this.cachedData.categories.filter(c => c.active), 'categoryOrder').map(c => `<option value="${c.id}">${c.name} (${c.type})</option>`).join('');

        this.openModal('modal-recurring');
      });

      document.getElementById('recurring-form')?.addEventListener('submit', async (e) => {
        e.preventDefault();
        try {
          const data = {
            name: document.getElementById('rec-name').value,
            type: document.getElementById('rec-type').value,
            amount: document.getElementById('rec-amount').value,
            accountId: document.getElementById('rec-account').value,
            categoryId: document.getElementById('rec-category').value,
            frequency: document.getElementById('rec-frequency').value,
            startDate: document.getElementById('rec-start-date').value
          };
          const id = document.getElementById('rec-edit-id').value;
          if (id) await window.CashbookRecurring.updateRule(id, data); else await window.CashbookRecurring.createRule(data);
          this.closeModal('modal-recurring');
          await this.refreshAll();
        } catch (err) {
          alert('Error: ' + err.message);
        }
      });

      document.getElementById('add-debt-btn')?.addEventListener('click', () => {
        this.openAddTransactionModal('debt');
      });

      document.getElementById('debt-edit-form')?.addEventListener('submit', async (e) => {
        e.preventDefault();
        try {
          await window.CashbookDebts.updateDebt(document.getElementById('edit-debt-id').value, {
            person: document.getElementById('edit-debt-person').value,
            principal: document.getElementById('edit-debt-principal').value,
            startDate: document.getElementById('edit-debt-date').value,
            remark: document.getElementById('edit-debt-remark').value
          });
          this.closeModal('modal-debt-edit'); await this.refreshAll();
        } catch (err) { alert('Error: ' + err.message); }
      });

      document.getElementById('debt-settle-form')?.addEventListener('submit', async (e) => {
        e.preventDefault();
        const debtId = document.getElementById('settle-debt-id').value;
        const reason = document.getElementById('settle-reason').value;
        const note = document.getElementById('settle-note').value;
        try {
          await window.CashbookDebts.settleDebtManually(debtId, reason, note);
          this.closeModal('modal-debt-settle');
          await this.refreshAll();
        } catch (err) {
          alert('Settlement failed: ' + err.message);
        }
      });

      // Admin Accounts
      document.getElementById('admin-add-account-btn')?.addEventListener('click', () => {
        document.getElementById('account-edit-id').value = '';
        document.getElementById('account-modal-title').textContent = 'New Account';
        document.getElementById('acc-name').value = '';
        document.getElementById('acc-type').value = 'bank';
        document.getElementById('acc-credit-limit').value = '';
        document.getElementById('acc-opening-balance').value = '';
        document.getElementById('acc-remark').value = '';
        document.getElementById('acc-credit-limit-group').style.display = 'none';
        document.getElementById('acc-opening-balance-group').style.display = 'block';
        document.getElementById('acc-edit-type-help').style.display = 'none';
        this.openModal('modal-account');
      });

      document.getElementById('acc-type')?.addEventListener('change', (e) => {
        const isCard = e.target.value === 'credit_card';
        document.getElementById('acc-credit-limit-group').style.display = isCard ? 'block' : 'none';
      });

      document.getElementById('account-form')?.addEventListener('submit', async (e) => {
        e.preventDefault();
        try {
          const editId = document.getElementById('account-edit-id').value;
          const accountData = {
            name: document.getElementById('acc-name').value,
            type: document.getElementById('acc-type').value,
            creditLimit: document.getElementById('acc-credit-limit').value,
            remark: document.getElementById('acc-remark').value
          };
          if (editId) {
            const existing = this.cachedData.accounts.find(a => a.id === editId);
            if (existing && existing.type !== accountData.type && !confirm('Changing this account type changes how all its historical transactions affect the calculated balance. Continue?')) return;
            const nextOpening = Number(document.getElementById('acc-opening-balance').value || 0);
            const oldOpening = (this.cachedData.transactions || []).filter(tx => tx.accountId === editId && tx.type === 'adjustment' &&
              (tx.openingBalance === true || tx.remark === 'Opening balance' || tx.remark === 'Opening negative balance'))
              .reduce((sum, tx) => sum + (Number.isFinite(Number(tx.balanceDelta)) ? Number(tx.balanceDelta) : (tx.remark === 'Opening negative balance' ? -Number(tx.amount) : Number(tx.amount))), 0);
            const delta = nextOpening - oldOpening;
            const current = existing?.type === 'credit_card' ? -(this.cachedData.accountBalances[editId]?.outstanding || 0) : (this.cachedData.accountBalances[editId]?.balance || 0);
            const projected = current + delta;
            if (Math.abs(delta) >= 0.005 && !confirm(`If you edit ${existing.name}'s opening balance, your current balance will be ${window.CashbookConfig.formatCurrency(projected)}. Do you want to continue?`)) return;
            await window.CashbookAccounts.updateOpeningBalance(editId, nextOpening);
            await window.CashbookAccounts.updateAccount(editId, accountData);
          } else {
            await window.CashbookAccounts.createAccount(accountData, document.getElementById('acc-opening-balance').value);
          }

          this.closeModal('modal-account');
          await this.refreshAll();
        } catch (err) {
          alert('Error: ' + err.message);
        }
      });

      // Admin Categories
      document.getElementById('admin-add-category-btn')?.addEventListener('click', () => {
        document.getElementById('cat-edit-id').value = '';
        document.getElementById('cat-name').value = '';
        document.getElementById('cat-type').value = 'expense';

        const parentSel = document.getElementById('cat-parent');
        parentSel.innerHTML = '<option value="">-- None (Top Level) --</option>' +
          this.orderByPreference(this.cachedData.categories.filter(c => c.active), 'categoryOrder').map(c => `<option value="${c.id}">${c.name}</option>`).join('');

        this.openModal('modal-category');
      });

      document.getElementById('category-form')?.addEventListener('submit', async (e) => {
        e.preventDefault();
        try {
          await window.CashbookCategories.createCategory({
            name: document.getElementById('cat-name').value,
            type: document.getElementById('cat-type').value,
            parentId: document.getElementById('cat-parent').value || null,
            remark: document.getElementById('cat-remark').value
          });
          this.closeModal('modal-category');
          await this.refreshAll();
        } catch (err) {
          alert('Error: ' + err.message);
        }
      });

      // CSV Import Inspect & Preview
      document.getElementById('csv-parse-btn')?.addEventListener('click', () => {
        const fileInput = document.getElementById('csv-file-input');
        if (!fileInput.files || fileInput.files.length === 0) {
          alert('Please select a CSV file first.');
          return;
        }

        const file = fileInput.files[0];
        const reader = new FileReader();
        reader.onload = async (event) => {
          try {
            const csvText = event.target.result;
            const validation = await window.CashbookCSV.validateImport(csvText);

            document.getElementById('csv-stat-total').textContent = validation.totalRows;
            document.getElementById('csv-stat-valid').textContent = validation.validRows.length;
            document.getElementById('csv-stat-dup').textContent = validation.duplicateRows.length;
            document.getElementById('csv-stat-invalid').textContent = validation.invalidRows.length;

            const detailsEl = document.getElementById('csv-preview-details');
            detailsEl.innerHTML = `
              <p style="font-size: 13px; margin-bottom: 8px;">
                ${validation.validRows.length} transactions ready to insert.
                ${validation.duplicateRows.length} duplicates will be skipped.
                ${validation.invalidRows.length} invalid rows rejected.
              </p>
              ${validation.invalidRows.length > 0 ? `
                <div class="alert-box alert-danger">
                  <div><strong>Errors:</strong><ul style="margin-left: 16px;">${validation.invalidRows.slice(0, 5).map(r => `<li>Row ${r.rowNum}: ${r.reason}</li>`).join('')}</ul></div>
                </div>
              ` : ''}
            `;

            this.pendingCSVRows = validation.validRows;
            document.getElementById('confirm-csv-import-label').textContent = `Import ${validation.validRows.length} Valid Rows`;
            document.getElementById('confirm-csv-import-btn').disabled = validation.validRows.length === 0;

            this.openModal('modal-csv-preview');
          } catch (err) {
            alert('CSV inspection failed: ' + err.message);
          }
        };
        reader.readAsText(file);
      });

      document.getElementById('confirm-csv-import-btn')?.addEventListener('click', async () => {
        if (!this.pendingCSVRows || this.pendingCSVRows.length === 0) return;
        const count = await window.CashbookCSV.executeImport(this.pendingCSVRows);
        this.pendingCSVRows = null;
        this.closeModal('modal-csv-preview');
        await this.refreshAll();
        alert(`Successfully imported ${count} transactions.`);
      });

      // Backup Download
      document.getElementById('backup-download-btn')?.addEventListener('click', async () => {
        await window.CashbookBackup.exportFullBackup();
        alert('Full database backup JSON downloaded successfully. Save it in your private offline directory.');
      });

      // Restore Inspect & Execute
      document.getElementById('restore-inspect-btn')?.addEventListener('click', () => {
        const fileInput = document.getElementById('restore-file-input');
        if (!fileInput.files || fileInput.files.length === 0) {
          alert('Please select a backup JSON file first.');
          return;
        }

        const file = fileInput.files[0];
        const reader = new FileReader();
        reader.onload = (event) => {
          try {
            const validation = window.CashbookBackup.validateBackupPayload(event.target.result);
            this.pendingRestoreData = validation.data;

            const summaryEl = document.getElementById('restore-summary-content');
            summaryEl.innerHTML = `
              <p><strong>Backup Date:</strong> ${validation.summary.exportedAt}</p>
              <p><strong>Contents:</strong> ${validation.summary.counts.transactions || 0} transactions, ${validation.summary.counts.accounts || 0} accounts, ${validation.summary.counts.categories || 0} categories.</p>
            `;

            document.getElementById('restore-confirm-input').value = '';
            document.getElementById('execute-restore-btn').disabled = true;
            this.openModal('modal-restore-confirm');
          } catch (err) {
            alert('Restore validation failed: ' + err.message);
          }
        };
        reader.readAsText(file);
      });

      document.getElementById('restore-confirm-input')?.addEventListener('input', (e) => {
        document.getElementById('execute-restore-btn').disabled = (e.target.value !== 'RESTORE');
      });

      document.getElementById('execute-restore-btn')?.addEventListener('click', async () => {
        if (!this.pendingRestoreData) return;
        try {
          await window.CashbookBackup.executeRestore(this.pendingRestoreData);
          this.pendingRestoreData = null;
          this.closeModal('modal-restore-confirm');
          await this.refreshAll();
          alert('Database restored successfully.');
        } catch (err) {
          alert('Restore failed: ' + err.message);
        }
      });

      // Persistent Storage Request
      document.getElementById('request-persist-btn')?.addEventListener('click', async () => {
        const success = await window.CashbookStorage.requestPersistence();
        if (success) {
          alert('Persistent storage granted by browser! Cashbook data will be protected from automated cleanup.');
        } else {
          alert('Browser did not grant persistence or it was already active.');
        }
        this.renderAdminStorage();
      });

      // Database Verification
      document.getElementById('run-verification-btn')?.addEventListener('click', async () => {
        const container = document.getElementById('verification-results-container');
        container.innerHTML = '<p class="form-help">Auditing referential integrity across all 9 object stores...</p>';

        const audit = await window.CashbookVerification.runFullAudit();

        if (audit.healthy) {
          container.innerHTML = `
            <div class="alert-box alert-success" style="margin-top: 12px;">
              <span class="material-icons">check_circle</span>
              <div>
                <strong>Database is healthy!</strong> All ${audit.stats.totalTransactions} transactions, ${audit.stats.totalAccounts} accounts, and foreign references are intact.
              </div>
            </div>
          `;
          return;
        }

        container.innerHTML = `
          <div class="alert-box alert-danger" style="margin-top: 12px;">
            <span class="material-icons">warning</span>
            <div><strong>${audit.issues.length} Integrity Issues Detected:</strong></div>
          </div>
          <div class="table-responsive">
            <table class="data-table">
              <thead>
                <tr>
                  <th>Severity</th>
                  <th>Entity</th>
                  <th>Description</th>
                  <th>Repair</th>
                </tr>
              </thead>
              <tbody>
                ${audit.issues.map(iss => `
                  <tr>
                    <td><span class="badge ${iss.severity === 'CRITICAL' ? 'badge-expense' : 'badge-debt'}">${iss.severity}</span></td>
                    <td>${iss.entity}</td>
                    <td>${this.escapeHTML(iss.description)}</td>
                    <td>
                      ${iss.repairable ? `
                        <button class="btn btn-secondary execute-repair-btn" data-issue='${JSON.stringify(iss)}' style="font-size: 11px; padding: 2px 6px;">
                          Repair
                        </button>
                      ` : '<span class="form-help">Manual review</span>'}
                    </td>
                  </tr>
                `).join('')}
              </tbody>
            </table>
          </div>
        `;

        container.querySelectorAll('.execute-repair-btn').forEach(btn => {
          btn.addEventListener('click', async (e) => {
            const issueData = JSON.parse(e.currentTarget.getAttribute('data-issue'));
            if (confirm(`Execute repair: "${issueData.repairAction}" on ${issueData.entity} ${issueData.id}?`)) {
              await window.CashbookVerification.executeRepair(issueData);
              document.getElementById('run-verification-btn').click();
            }
          });
        });
      });

      // Settings Form
      document.getElementById('settings-form')?.addEventListener('submit', (e) => {
        e.preventDefault();
        window.CashbookConfig.update({
          appName: document.getElementById('setting-app-name').value.trim(),
          appIcon: document.getElementById('setting-app-icon').value.trim(),
          currency: { code: 'CUR', symbol: document.getElementById('setting-currency-symbol').value.trim(), placement: 'before' },
          dateFormat: document.getElementById('setting-date-format').value,
          storageWarningThreshold: Number(document.getElementById('setting-storage-warning').value),
          backupReminderDays: Number(document.getElementById('setting-backup-days').value)
        });
        alert('Settings saved.');
        this.refreshAll();
      });

      // Setup Wizard Navigation
      document.getElementById('wizard-next-1')?.addEventListener('click', () => this.showWizardStep(2));
      document.getElementById('wizard-prev-2')?.addEventListener('click', () => this.showWizardStep(1));
      document.getElementById('wizard-next-2')?.addEventListener('click', () => this.showWizardStep(3));
      document.getElementById('wizard-prev-3')?.addEventListener('click', () => this.showWizardStep(2));
      document.getElementById('wizard-finish-btn')?.addEventListener('click', () => this.completeSetupWizard());
    }

    escapeHTML(str) {
      if (!str) return '';
      return String(str)
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;')
        .replace(/'/g, '&#039;');
    }
  }

  window.CashbookApp = new AppController();

  document.addEventListener('DOMContentLoaded', () => {
    window.CashbookApp.init();
  });
})(window);
