/**
 * js/verification.js - Diagnostic & Database Integrity Verification Tool
 * 
 * Verifies referential integrity, orphan records, anomalous calculations,
 * and duplicate keys across all 9 object stores.
 * 
 * FUNDAMENTAL RULE:
 * Never silently modifies financial data. All repair actions require explicit user confirmation.
 */

(function(window) {
  'use strict';

  class VerificationManager {
    constructor() {
      this.db = window.CashbookDB;
    }

    /**
     * Run comprehensive diagnostic scan
     */
    async runFullAudit() {
      const issues = [];
      const stats = {
        totalAccounts: 0,
        totalCategories: 0,
        totalTransactions: 0,
        totalDebts: 0,
        totalRecurringRules: 0,
        totalSavingPlans: 0,
        totalSavingsGoals: 0,
        totalSpendingLimits: 0,
        issuesCount: 0
      };

      // Fetch all stores
      const accounts = await this.db.getAll('accounts');
      const categories = await this.db.getAll('categories');
      const transactions = await this.db.getAll('transactions');
      const debts = await this.db.getAll('debts');
      const recurringRules = await this.db.getAll('recurringRules');
      const savingPlans = await this.db.getAll('savingPlans');
      const savingsGoals = await this.db.getAll('savingsGoals');
      const spendingLimits = await this.db.getAll('spendingLimits');

      stats.totalAccounts = accounts.length;
      stats.totalCategories = categories.length;
      stats.totalTransactions = transactions.length;
      stats.totalDebts = debts.length;
      stats.totalRecurringRules = recurringRules.length;
      stats.totalSavingPlans = savingPlans.length;
      stats.totalSavingsGoals = savingsGoals.length;
      stats.totalSpendingLimits = spendingLimits.length;

      const accountMap = new Map(accounts.map(a => [a.id, a]));
      const categoryMap = new Map(categories.map(c => [c.id, c]));
      const debtMap = new Map(debts.map(d => [d.id, d]));
      const recurringMap = new Map(recurringRules.map(r => [r.id, r]));
      const savingPlanMap = new Map(savingPlans.map(s => [s.id, s]));
      const savingsGoalMap = new Map(savingsGoals.map(g => [g.id, g]));

      // 1. Transaction Audits
      const txIdSet = new Set();

      for (const tx of transactions) {
        // Check duplicate IDs
        if (txIdSet.has(tx.id)) {
          issues.push({
            severity: 'CRITICAL',
            entity: 'transaction',
            id: tx.id,
            description: `Duplicate transaction ID detected: "${tx.id}".`,
            repairable: false
          });
        }
        txIdSet.add(tx.id);

        // Check amount validity
        const amt = Number(tx.amount);
        if (isNaN(amt) || amt <= 0) {
          issues.push({
            severity: 'CRITICAL',
            entity: 'transaction',
            id: tx.id,
            description: `Transaction has invalid amount (${tx.amount}).`,
            repairable: false
          });
        }

        // Check date validity
        if (!tx.date || !/^\d{4}-\d{2}-\d{2}$/.test(tx.date)) {
          issues.push({
            severity: 'CRITICAL',
            entity: 'transaction',
            id: tx.id,
            description: `Transaction has malformed or missing date (${tx.date}).`,
            repairable: false
          });
        }

        // Check account references
        if (tx.accountId && !accountMap.has(tx.accountId)) {
          issues.push({
            severity: 'HIGH',
            entity: 'transaction',
            id: tx.id,
            description: `Transaction references non-existent accountId "${tx.accountId}".`,
            repairable: true,
            repairAction: 'relink_account'
          });
        }

        if (tx.fromAccountId && !accountMap.has(tx.fromAccountId)) {
          issues.push({
            severity: 'HIGH',
            entity: 'transaction',
            id: tx.id,
            description: `Transfer/Debt references non-existent fromAccountId "${tx.fromAccountId}".`,
            repairable: true,
            repairAction: 'relink_account'
          });
        }

        if (tx.toAccountId && !accountMap.has(tx.toAccountId)) {
          issues.push({
            severity: 'HIGH',
            entity: 'transaction',
            id: tx.id,
            description: `Transfer/Debt references non-existent toAccountId "${tx.toAccountId}".`,
            repairable: true,
            repairAction: 'relink_account'
          });
        }

        // Check category references
        if (tx.categoryId && !categoryMap.has(tx.categoryId)) {
          issues.push({
            severity: 'MEDIUM',
            entity: 'transaction',
            id: tx.id,
            description: `Transaction references non-existent categoryId "${tx.categoryId}".`,
            repairable: true,
            repairAction: 'remove_category_ref'
          });
        }

        // Check debt references
        if (tx.debtId && !debtMap.has(tx.debtId)) {
          issues.push({
            severity: 'HIGH',
            entity: 'transaction',
            id: tx.id,
            description: `Debt transaction references non-existent debtId "${tx.debtId}".`,
            repairable: false
          });
        }

        // Check recurring rule references
        if (tx.recurringRuleId && !recurringMap.has(tx.recurringRuleId)) {
          issues.push({
            severity: 'LOW',
            entity: 'transaction',
            id: tx.id,
            description: `Transaction references deleted or non-existent recurringRuleId "${tx.recurringRuleId}".`,
            repairable: true,
            repairAction: 'clear_recurring_ref'
          });
        }

        // Check saving plan references
        if (tx.savingPlanId && !savingPlanMap.has(tx.savingPlanId)) {
          issues.push({
            severity: 'MEDIUM',
            entity: 'transaction',
            id: tx.id,
            description: `Transfer references non-existent savingPlanId "${tx.savingPlanId}".`,
            repairable: true,
            repairAction: 'clear_saving_plan_ref'
          });
        }

        // Check savings goal references
        if (tx.savingsGoalId && !savingsGoalMap.has(tx.savingsGoalId)) {
          issues.push({
            severity: 'MEDIUM',
            entity: 'transaction',
            id: tx.id,
            description: `Transfer references non-existent savingsGoalId "${tx.savingsGoalId}".`,
            repairable: true,
            repairAction: 'clear_savings_goal_ref'
          });
        }
      }

      // 2. Debt Calculation Consistency
      const calculatedDebts = window.CashbookCalculations.calculateDebts(debts, transactions);
      for (const debt of calculatedDebts) {
        if (debt.totalRepaid > debt.principal && !debt.settlementReason) {
          issues.push({
            severity: 'MEDIUM',
            entity: 'debt',
            id: debt.id,
            description: `Debt for "${debt.person}" has total repayments (${debt.totalRepaid}) exceeding principal (${debt.principal}).`,
            repairable: false
          });
        }
      }

      // 3. Spending Limits Category references
      for (const limit of spendingLimits) {
        if (!categoryMap.has(limit.categoryId)) {
          issues.push({
            severity: 'MEDIUM',
            entity: 'spendingLimit',
            id: limit.id,
            description: `Spending limit references non-existent categoryId "${limit.categoryId}".`,
            repairable: true,
            repairAction: 'delete_orphaned_limit'
          });
        }
      }

      // 4. Category Parent Hierarchy Cycles
      for (const cat of categories) {
        if (cat.parentId) {
          if (!categoryMap.has(cat.parentId)) {
            issues.push({
              severity: 'LOW',
              entity: 'category',
              id: cat.id,
              description: `Category "${cat.name}" references non-existent parentId "${cat.parentId}".`,
              repairable: true,
              repairAction: 'clear_category_parent'
            });
          } else if (cat.parentId === cat.id) {
            issues.push({
              severity: 'MEDIUM',
              entity: 'category',
              id: cat.id,
              description: `Category "${cat.name}" has itself as parent.`,
              repairable: true,
              repairAction: 'clear_category_parent'
            });
          }
        }
      }

      stats.issuesCount = issues.length;

      return {
        stats,
        issues,
        healthy: issues.length === 0
      };
    }

    /**
     * Explicit safe repair action execution (only executed after user confirmation)
     */
    async executeRepair(issue) {
      if (!issue || !issue.repairAction) {
        throw new Error('This issue cannot be automatically repaired.');
      }

      switch (issue.repairAction) {
        case 'remove_category_ref': {
          const tx = await this.db.get('transactions', issue.id);
          if (tx) {
            tx.categoryId = null;
            tx.updatedAt = new Date().toISOString();
            await this.db.put('transactions', tx);
          }
          break;
        }

        case 'clear_recurring_ref': {
          const tx = await this.db.get('transactions', issue.id);
          if (tx) {
            tx.recurringRuleId = null;
            tx.updatedAt = new Date().toISOString();
            await this.db.put('transactions', tx);
          }
          break;
        }

        case 'clear_saving_plan_ref': {
          const tx = await this.db.get('transactions', issue.id);
          if (tx) {
            tx.savingPlanId = null;
            tx.updatedAt = new Date().toISOString();
            await this.db.put('transactions', tx);
          }
          break;
        }

        case 'clear_savings_goal_ref': {
          const tx = await this.db.get('transactions', issue.id);
          if (tx) {
            tx.savingsGoalId = null;
            tx.updatedAt = new Date().toISOString();
            await this.db.put('transactions', tx);
          }
          break;
        }

        case 'delete_orphaned_limit': {
          await this.db.delete('spendingLimits', issue.id);
          break;
        }

        case 'clear_category_parent': {
          const cat = await this.db.get('categories', issue.id);
          if (cat) {
            cat.parentId = null;
            cat.updatedAt = new Date().toISOString();
            await this.db.put('categories', cat);
          }
          break;
        }

        default:
          throw new Error(`Unsupported repair action: ${issue.repairAction}`);
      }

      return true;
    }
  }

  window.CashbookVerification = new VerificationManager();
})(window);
