/**
 * js/calculations.js - Pure Accounting & Financial Calculation Engine
 * 
 * Implements strict double-entry principles, derived balances, net worth,
 * debt tracking, savings allocations, budgets, and spending pace projections.
 * 
 * NEVER mutates database data; operates as pure functions on collections.
 */

(function(window) {
  'use strict';

  class AccountingEngine {
    /**
     * Calculate derived balance or liability for all accounts based on transactions.
     * Returns a map: { [accountId]: { balance, outstanding, availableCredit, type, ... } }
     */
    calculateAccountBalances(accounts = [], transactions = [], debts = []) {
      const debtMap = new Map((debts || []).map(d => [d.id, d]));
      const balances = {};

      for (const acc of accounts) {
        balances[acc.id] = {
          id: acc.id,
          name: acc.name,
          type: acc.type, // 'bank' | 'cash' | 'credit_card'
          active: acc.active,
          creditLimit: Number(acc.creditLimit) || 0,
          balance: 0,        // For bank and cash (asset)
          outstanding: 0,    // For credit cards (liability, positive number)
          availableCredit: 0 // For credit cards
        };
      }

      for (const tx of transactions) {
        const amount = Number(tx.amount) || 0;
        if (amount === 0) continue;

        switch (tx.type) {
          case 'income': {
            if (balances[tx.accountId]) {
              balances[tx.accountId].balance += amount;
            }
            break;
          }

          case 'expense': {
            if (balances[tx.accountId]) {
              if (balances[tx.accountId].type === 'credit_card') {
                // Spending on credit card increases liability/outstanding
                balances[tx.accountId].outstanding += amount;
              } else {
                // Bank or cash spending decreases asset balance
                balances[tx.accountId].balance -= amount;
              }
            }
            break;
          }

          case 'transfer': {
            // fromAccountId decreases, toAccountId increases
            if (balances[tx.fromAccountId]) {
              if (balances[tx.fromAccountId].type === 'credit_card') {
                // Cash advance/transfer out of credit card increases card debt
                balances[tx.fromAccountId].outstanding += amount;
              } else {
                balances[tx.fromAccountId].balance -= amount;
              }
            }

            if (balances[tx.toAccountId]) {
              if (balances[tx.toAccountId].type === 'credit_card') {
                // Payment towards credit card liability decreases outstanding!
                balances[tx.toAccountId].outstanding -= amount;
              } else {
                balances[tx.toAccountId].balance += amount;
              }
            }
            break;
          }

          case 'adjustment': {
            // Opening balance or reconciliation adjustment
            if (balances[tx.accountId]) {
              if (balances[tx.accountId].type === 'credit_card') {
                // Positive adjustment on credit card reduces liability; negative increases liability
                balances[tx.accountId].outstanding -= Number.isFinite(Number(tx.balanceDelta)) ? Number(tx.balanceDelta) : (tx.remark === 'Opening negative balance' ? -amount : amount);
              } else {
                balances[tx.accountId].balance += Number.isFinite(Number(tx.balanceDelta)) ? Number(tx.balanceDelta) : (tx.remark === 'Opening negative balance' ? -amount : amount);
              }
            }
            break;
          }

          case 'retrospective_offset': {
            if (balances[tx.accountId]) {
              balances[tx.accountId].balance += Number(tx.balanceDelta) || 0;
            }
            break;
          }

          case 'debt_lend': {
            // Money lent out from user's bank/cash account
            // Decreases the source account balance
            if (balances[tx.fromAccountId]) {
              balances[tx.fromAccountId].balance -= amount;
            }
            break;
          }

          case 'debt_borrow': {
            // Money borrowed into user's bank/cash account
            // Increases the destination account balance
            if (balances[tx.toAccountId]) {
              balances[tx.toAccountId].balance += amount;
            }
            break;
          }

          case 'debt_repayment': {
            const debt = debtMap.get(tx.debtId);
            if (debt) {
              if (debt.direction === 'lent') {
                // Repayment received from borrower into user's account
                // Increases user's account balance
                const targetAcc = tx.toAccountId || tx.accountId;
                if (balances[targetAcc]) {
                  balances[targetAcc].balance += amount;
                }
              } else if (debt.direction === 'borrowed') {
                // Repayment paid by user to lender from user's account
                // Decreases user's account balance
                const sourceAcc = tx.fromAccountId || tx.accountId;
                if (balances[sourceAcc]) {
                  balances[sourceAcc].balance -= amount;
                }
              }
            }
            break;
          }
        }
      }

      // Compute availableCredit for credit cards
      for (const id in balances) {
        const item = balances[id];
        if (item.type === 'credit_card') {
          // Available credit = credit limit - outstanding
          item.availableCredit = item.creditLimit - item.outstanding;
        }
      }

      return balances;
    }

    /**
     * Calculate derived debt balances and settlement status.
     * Outstanding = principal - repayments
     */
    calculateDebts(debts = [], transactions = []) {
      const repaymentsByDebt = {};

      for (const tx of transactions) {
        if (tx.type === 'debt_repayment' && tx.debtId) {
          repaymentsByDebt[tx.debtId] = (repaymentsByDebt[tx.debtId] || 0) + (Number(tx.amount) || 0);
        }
      }

      return debts.map(debt => {
        const principal = Number(debt.principal) || 0;
        const totalRepaid = repaymentsByDebt[debt.id] || 0;
        const outstanding = Math.max(0, principal - totalRepaid);
        
        let derivedStatus = debt.status;
        if (outstanding <= 0 && (!debt.status || debt.status === 'active')) {
          derivedStatus = 'settled';
        }

        return {
          ...debt,
          principal,
          totalRepaid,
          outstanding,
          derivedStatus,
          isFullyRepaid: outstanding === 0
        };
      });
    }

    /**
     * Calculate Net Worth:
     * Assets = Bank balances + Cash balances + Receivables (money lent remaining)
     * Liabilities = Credit card outstanding + Payables (money borrowed remaining)
     * Net Worth = Assets - Liabilities
     */
    calculateNetWorth(accountBalances = {}, calculatedDebts = []) {
      let totalBank = 0;
      let totalCash = 0;
      let totalCreditCardOutstanding = 0;

      for (const id in accountBalances) {
        const acc = accountBalances[id];
        if (!acc.active && acc.balance === 0 && acc.outstanding === 0) continue;

        if (acc.type === 'bank') {
          totalBank += acc.balance;
        } else if (acc.type === 'cash') {
          totalCash += acc.balance;
        } else if (acc.type === 'credit_card') {
          totalCreditCardOutstanding += acc.outstanding;
        }
      }

      let totalReceivables = 0; // Money others owe user (assets)
      let totalPayables = 0;    // Money user owes others (liabilities)

      for (const debt of calculatedDebts) {
        if (debt.derivedStatus === 'settled') continue;

        if (debt.direction === 'lent') {
          totalReceivables += debt.outstanding;
        } else if (debt.direction === 'borrowed') {
          totalPayables += debt.outstanding;
        }
      }

      const totalAssets = totalBank + totalCash + totalReceivables;
      const totalLiabilities = totalCreditCardOutstanding + totalPayables;
      const netWorth = totalAssets - totalLiabilities;

      return {
        totalAssets,
        totalLiabilities,
        netWorth,
        breakdown: {
          totalBank,
          totalCash,
          totalReceivables,
          totalCreditCardOutstanding,
          totalPayables
        }
      };
    }

    /**
     * Filter transactions by date range
     */
    filterTransactionsByDate(transactions = [], startDate, endDate) {
      return transactions.filter(tx => {
        if (!tx.date) return false;
        if (startDate && tx.date < startDate) return false;
        if (endDate && tx.date > endDate) return false;
        return true;
      });
    }

    /**
     * Calculate Period Analytics:
     * Income: sum of income in period
     * Expenses: sum of expenses in period
     * Net Cash Flow: Income - Expenses
     * (Transfers, Debt movements, Adjustments do NOT affect Income or Expenses)
     */
    calculatePeriodSummary(transactions = []) {
      let income = 0;
      let expenses = 0;

      for (const tx of transactions) {
        const amt = Number(tx.amount) || 0;
        if (tx.type === 'income') {
          income += amt;
        } else if (tx.type === 'expense') {
          expenses += amt;
        }
      }

      const netCashFlow = income - expenses;

      return {
        income,
        expenses,
        netCashFlow
      };
    }

    /**
     * Calculate daily spending series for charts
     * Returns array of { date, amount, cumulative }
     */
    calculateDailySpending(transactions = [], startDate, endDate) {
      const dailyMap = new Map();

      // Initialize all dates in range with 0 if range is reasonable (<= 90 days)
      if (startDate && endDate) {
        const start = new Date(startDate + 'T00:00:00');
        const end = new Date(endDate + 'T00:00:00');
        const diffDays = Math.round((end - start) / (1000 * 60 * 60 * 24));
        if (diffDays >= 0 && diffDays <= 93) {
          const curr = new Date(start);
          while (curr <= end) {
            const y = curr.getFullYear();
            const m = String(curr.getMonth() + 1).padStart(2, '0');
            const d = String(curr.getDate()).padStart(2, '0');
            dailyMap.set(`${y}-${m}-${d}`, 0);
            curr.setDate(curr.getDate() + 1);
          }
        }
      }

      for (const tx of transactions) {
        if (tx.type === 'expense' && tx.date) {
          const amt = Number(tx.amount) || 0;
          dailyMap.set(tx.date, (dailyMap.get(tx.date) || 0) + amt);
        }
      }

      // Sort dates
      const sortedDates = Array.from(dailyMap.keys()).sort();
      let cumulative = 0;

      return sortedDates.map(date => {
        const amount = dailyMap.get(date);
        cumulative += amount;
        return {
          date,
          amount,
          cumulative
        };
      });
    }

    /**
     * Category Spending Breakdown for selected period
     */
    calculateCategorySpending(transactions = [], categories = []) {
      const catMap = new Map(categories.map(c => [c.id, c]));
      const spendingByCat = new Map();
      let totalExpense = 0;

      for (const tx of transactions) {
        if (tx.type === 'expense') {
          const amt = Number(tx.amount) || 0;
          const catId = tx.categoryId || 'uncategorized';
          spendingByCat.set(catId, (spendingByCat.get(catId) || 0) + amt);
          totalExpense += amt;
        }
      }

      const breakdown = [];
      for (const [catId, amount] of spendingByCat.entries()) {
        const cat = catMap.get(catId);
        const name = cat ? cat.name : (catId === 'uncategorized' ? 'Uncategorized' : 'Unknown Category');
        const percentage = totalExpense > 0 ? (amount / totalExpense) * 100 : 0;
        breakdown.push({
          categoryId: catId,
          name,
          amount,
          percentage
        });
      }

      // Sort descending by amount
      breakdown.sort((a, b) => b.amount - a.amount);

      return {
        totalExpense,
        breakdown
      };
    }

    /**
     * Calculate Spending Limits (Budgets) vs Actual for a specific month
     * Preserves limit history based on startDate/endDate of spending limits.
     * Calculates Pace and Projected month-end spend.
     */
    calculateBudgetUsage(spendingLimits = [], transactions = [], categories = [], targetMonth) {
      // targetMonth format: 'YYYY-MM'
      const [yearStr, monthStr] = targetMonth.split('-');
      const year = parseInt(yearStr, 10);
      const month = parseInt(monthStr, 10); // 1-12
      const daysInMonth = new Date(year, month, 0).getDate();

      const now = new Date();
      const currentYear = now.getFullYear();
      const currentMonth = now.getMonth() + 1;
      const isCurrentMonth = (year === currentYear && month === currentMonth);
      const currentDay = isCurrentMonth ? Math.min(now.getDate(), daysInMonth) : daysInMonth;

      const catMap = new Map(categories.map(c => [c.id, c]));

      // Active limits for this month
      const startOfMonth = `${targetMonth}-01`;
      const endOfMonth = `${targetMonth}-${String(daysInMonth).padStart(2, '0')}`;

      // Sum expenses per category in this month
      const expensePerCategory = new Map();
      for (const tx of transactions) {
        if (tx.type === 'expense' && tx.date && tx.date.startsWith(targetMonth)) {
          const amt = Number(tx.amount) || 0;
          if (tx.categoryId) {
            expensePerCategory.set(tx.categoryId, (expensePerCategory.get(tx.categoryId) || 0) + amt);
          }
        }
      }

      // Filter limits that were active in targetMonth
      const activeLimits = spendingLimits.filter(limit => {
        if (!limit.active && limit.endDate && limit.endDate < startOfMonth) return false;
        if (limit.startDate && limit.startDate > endOfMonth) return false;
        if (limit.endDate && limit.endDate < startOfMonth) return false;
        return true;
      });

      return activeLimits.map(limit => {
        const category = catMap.get(limit.categoryId);
        const categoryName = category ? category.name : 'Unknown Category';
        const limitAmount = Number(limit.amount) || 0;
        const spent = expensePerCategory.get(limit.categoryId) || 0;
        const remaining = Math.max(0, limitAmount - spent);
        const overLimit = Math.max(0, spent - limitAmount);
        const percentage = limitAmount > 0 ? (spent / limitAmount) * 100 : 0;

        // Spending pace calculations
        const expectedPace = limitAmount > 0 ? (limitAmount / daysInMonth) * currentDay : 0;
        const paceDifference = spent - expectedPace; // > 0 means ahead of pace (spending faster)
        const avgDailySpending = currentDay > 0 ? spent / currentDay : 0;
        const projectedMonthEnd = avgDailySpending * daysInMonth;
        const projectedDifference = projectedMonthEnd - limitAmount;

        return {
          id: limit.id,
          categoryId: limit.categoryId,
          categoryName,
          limitAmount,
          spent,
          remaining,
          overLimit,
          percentage,
          expectedPace,
          paceDifference,
          avgDailySpending,
          projectedMonthEnd,
          projectedDifference,
          isOverBudget: spent > limitAmount,
          isAheadOfPace: paceDifference > 0,
          currentDay,
          daysInMonth
        };
      });
    }

    /**
     * Saving Plans Progress for a specific month
     * Only transfers explicitly associated with savingPlanId count!
     */
    calculateSavingPlansProgress(savingPlans = [], transactions = [], targetMonth) {
      const actualByPlan = new Map();

      for (const tx of transactions) {
        if (tx.type === 'transfer' && tx.savingPlanId && tx.date && tx.date.startsWith(targetMonth)) {
          const amt = Number(tx.amount) || 0;
          actualByPlan.set(tx.savingPlanId, (actualByPlan.get(tx.savingPlanId) || 0) + amt);
        }
      }

      return savingPlans.map(plan => {
        const monthlyTarget = Number(plan.monthlyTarget) || 0;
        const actualAllocated = actualByPlan.get(plan.id) || 0;
        const remaining = Math.max(0, monthlyTarget - actualAllocated);
        const percentage = monthlyTarget > 0 ? (actualAllocated / monthlyTarget) * 100 : 0;
        const isCompleted = actualAllocated >= monthlyTarget;

        return {
          ...plan,
          monthlyTarget,
          actualAllocated,
          remaining,
          percentage,
          isCompleted
        };
      });
    }

    /**
     * Savings Goals Progress (accumulation towards an objective)
     * Sum of all historical transfers tagged with savingsGoalId
     */
    calculateSavingsGoalsProgress(savingsGoals = [], transactions = []) {
      const savedByGoal = new Map();

      for (const tx of transactions) {
        if (tx.type === 'transfer' && tx.savingsGoalId) {
          const amt = Number(tx.amount) || 0;
          savedByGoal.set(tx.savingsGoalId, (savedByGoal.get(tx.savingsGoalId) || 0) + amt);
        }
      }

      const today = new Date();

      return savingsGoals.map(goal => {
        const targetAmount = Number(goal.targetAmount) || 0;
        const saved = savedByGoal.get(goal.id) || 0;
        const remaining = Math.max(0, targetAmount - saved);
        const percentage = targetAmount > 0 ? (saved / targetAmount) * 100 : 0;
        const isReached = saved >= targetAmount;

        let monthsRemaining = null;
        let requiredMonthlyRate = null;
        let isOnTrack = true;

        if (goal.targetDate) {
          const target = new Date(goal.targetDate + 'T00:00:00');
          const diffTime = target.getTime() - today.getTime();
          const diffDays = Math.ceil(diffTime / (1000 * 60 * 60 * 24));
          monthsRemaining = Math.max(0, Math.ceil(diffDays / 30.44));

          if (monthsRemaining > 0 && remaining > 0) {
            requiredMonthlyRate = remaining / monthsRemaining;
          } else if (remaining > 0 && monthsRemaining <= 0) {
            isOnTrack = false;
          }
        }

        return {
          ...goal,
          targetAmount,
          saved,
          remaining,
          percentage,
          isReached,
          monthsRemaining,
          requiredMonthlyRate,
          isOnTrack
        };
      });
    }
  }

  window.CashbookCalculations = new AccountingEngine();
})(window);
