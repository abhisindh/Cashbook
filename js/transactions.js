/**
 * js/transactions.js - Transaction Operations, Validation & Consequence Engine
 * 
 * Manages the single authoritative transaction history.
 * Enforces strict financial validations and provides consequence analysis
 * before edits and deletions.
 */

(function(window) {
  'use strict';

  class TransactionManager {
    constructor() {
      this.db = window.CashbookDB;
    }

    async getAll() {
      const txs = await this.db.getAll('transactions');
      // Sort by date descending, then createdAt descending
      return txs.sort((a, b) => {
        if (a.date !== b.date) {
          return b.date.localeCompare(a.date);
        }
        return (b.createdAt || '').localeCompare(a.createdAt || '');
      });
    }

    async getById(id) {
      return await this.db.get('transactions', id);
    }

    /**
     * Validate a transaction payload against accounting rules
     */
    async validate(txData, isUpdate = false) {
      const errors = [];

      // 1. Amount validation
      const amount = Number(txData.amount);
      if (isNaN(amount) || amount <= 0) {
        errors.push('Amount must be a positive number greater than zero.');
      }

      // 2. Date validation (YYYY-MM-DD)
      if (!txData.date || !/^\d{4}-\d{2}-\d{2}$/.test(txData.date)) {
        errors.push('A valid date in YYYY-MM-DD format is required.');
      }

      // 3. Type validation
      const validTypes = ['income', 'expense', 'transfer', 'adjustment', 'debt_lend', 'debt_borrow', 'debt_repayment'];
      if (!validTypes.includes(txData.type)) {
        errors.push(`Invalid transaction type: "${txData.type}".`);
      }

      // 4. Reference checks
      const allAccounts = await this.db.getAll('accounts');
      const accountMap = new Map(allAccounts.map(a => [a.id, a]));

      if (['income', 'expense', 'adjustment'].includes(txData.type)) {
        if (!txData.accountId || !accountMap.has(txData.accountId)) {
          errors.push('A valid account must be selected.');
        }

        if (['income', 'expense'].includes(txData.type)) {
          if (!txData.categoryId) {
            errors.push('A valid category must be selected.');
          } else {
            const cat = await this.db.get('categories', txData.categoryId);
            if (!cat) {
              errors.push('Selected category does not exist.');
            } else if (cat.type !== txData.type) {
              errors.push(`Category "${cat.name}" is a ${cat.type} category, but transaction is ${txData.type}.`);
            }
          }
        }
      }

      if (txData.type === 'transfer') {
        if (!txData.fromAccountId || !accountMap.has(txData.fromAccountId)) {
          errors.push('Valid source (From) account is required.');
        }
        if (!txData.toAccountId || !accountMap.has(txData.toAccountId)) {
          errors.push('Valid destination (To) account is required.');
        }
        if (txData.fromAccountId && txData.toAccountId && txData.fromAccountId === txData.toAccountId) {
          errors.push('Source and destination accounts must be different for a transfer.');
        }
        if (txData.categoryId) {
          errors.push('Transfers must not have an expense/income category because a transfer is not spending.');
        }
      }

      if (txData.type === 'debt_lend') {
        if (!txData.fromAccountId || !accountMap.has(txData.fromAccountId)) {
          errors.push('Source account (where money is lent from) is required.');
        }
      }

      if (txData.type === 'debt_borrow') {
        if (!txData.toAccountId || !accountMap.has(txData.toAccountId)) {
          errors.push('Destination account (where borrowed money is deposited) is required.');
        }
      }

      if (txData.type === 'debt_repayment') {
        if (!txData.debtId) {
          errors.push('Debt reference is required for a debt repayment.');
        } else {
          const debt = await this.db.get('debts', txData.debtId);
          if (!debt) {
            errors.push('Referenced debt does not exist.');
          } else {
            if (debt.direction === 'lent') {
              if (!txData.toAccountId && !txData.accountId) {
                errors.push('Destination account for received repayment is required.');
              }
            } else if (debt.direction === 'borrowed') {
              if (!txData.fromAccountId && !txData.accountId) {
                errors.push('Source account for made repayment is required.');
              }
            }
          }
        }
      }

      return {
        isValid: errors.length === 0,
        errors
      };
    }

    /**
     * Create a validated transaction and commit to IndexedDB
     */
    async create(txData) {
      const validation = await this.validate(txData, false);
      if (!validation.isValid) {
        throw new Error(validation.errors.join(' '));
      }

      const id = txData.id || this.db.generateId('tx');
      const transaction = {
        id,
        date: txData.date,
        type: txData.type,
        amount: Math.round(Number(txData.amount) * 100) / 100,
        accountId: txData.accountId || null,
        fromAccountId: txData.fromAccountId || null,
        toAccountId: txData.toAccountId || null,
        categoryId: txData.categoryId || null,
        debtId: txData.debtId || null,
        recurringRuleId: txData.recurringRuleId || null,
        savingPlanId: txData.savingPlanId || null,
        savingsGoalId: txData.savingsGoalId || null,
        remark: txData.remark ? txData.remark.trim() : '',
        createdAt: new Date().toISOString()
      };

      await this.db.add('transactions', transaction);

      // If this repayment settled a debt, check debt status
      if (transaction.type === 'debt_repayment' && transaction.debtId) {
        await this._checkDebtSettlement(transaction.debtId);
      }

      return transaction;
    }

    async createRetrospective(txData, targetBalance) {
      const target = Number(targetBalance);
      if (!Number.isFinite(target)) throw new Error('Enter the current account balance.');
      const validation = await this.validate(txData, false);
      if (!validation.isValid) throw new Error(validation.errors.join(' '));
      if (!['income', 'expense'].includes(txData.type)) throw new Error('Retrospective entries support income and expense transactions.');

      const account = await this.db.get('accounts', txData.accountId);
      if (!account || !['bank', 'cash'].includes(account.type)) {
        throw new Error('Retrospective entries are available for bank and cash accounts.');
      }

      const [accounts, transactions, debts] = await Promise.all([
        this.db.getAll('accounts'), this.db.getAll('transactions'), this.db.getAll('debts')
      ]);
      const balances = window.CashbookCalculations.calculateAccountBalances(accounts, transactions, debts);
      const currentBalance = Number(balances[account.id]?.balance) || 0;
      const amount = Math.round(Number(txData.amount) * 100) / 100;
      const transactionDelta = txData.type === 'income' ? amount : -amount;
      const balanceDelta = Math.round((target - currentBalance - transactionDelta) * 100) / 100;
      const groupId = this.db.generateId('retro');
      const now = new Date().toISOString();
      const transaction = {
        id: this.db.generateId('tx'), date: txData.date, type: txData.type, amount,
        accountId: account.id, categoryId: txData.categoryId || null,
        remark: txData.remark ? txData.remark.trim() : '', createdAt: now,
        retrospectiveGroupId: groupId
      };
      const records = [transaction];
      if (balanceDelta !== 0) {
        records.push({
          id: this.db.generateId('tx'), date: window.CashbookConfig.getTodayISO(),
          type: 'retrospective_offset', amount: Math.abs(balanceDelta), balanceDelta,
          accountId: account.id, remark: 'Paired balance offset for retrospective entry',
          createdAt: now, retrospectiveGroupId: groupId
        });
      }
      await this.db.batchAdd('transactions', records);
      return { transaction, groupId, balanceDelta };
    }

    /**
     * Analyze consequences before editing or deleting a transaction
     */
    async analyzeConsequences(txId, newValues = null) {
      const existing = await this.getById(txId);
      if (!existing) return [];

      const consequences = [];
      const isDelete = newValues === null;

      // Check debt links
      if (existing.debtId) {
        const debt = await this.db.get('debts', existing.debtId);
        const personName = debt ? debt.person : 'unknown';
        if (existing.type === 'debt_repayment') {
          if (isDelete) {
            consequences.push(`Deleting this repayment will increase the remaining outstanding balance for "${personName}".`);
          } else if (newValues && Number(newValues.amount) !== Number(existing.amount)) {
            consequences.push(`Changing the repayment amount will alter the remaining outstanding balance for "${personName}".`);
          }
        } else if (['debt_lend', 'debt_borrow'].includes(existing.type)) {
          if (isDelete) {
            consequences.push(`Deleting the initial debt transaction will leave the debt record without its originating transaction.`);
          }
        }
      }

      // Check savings plan links
      if (existing.savingPlanId) {
        const plan = await this.db.get('savingPlans', existing.savingPlanId);
        const planName = plan ? plan.name : 'saving plan';
        consequences.push(`This transfer is linked to "${planName}". Modifying or deleting it will alter actual savings progress for this plan.`);
      }

      // Check savings goal links
      if (existing.savingsGoalId) {
        const goal = await this.db.get('savingsGoals', existing.savingsGoalId);
        const goalName = goal ? goal.name : 'savings goal';
        consequences.push(`This transfer is linked to "${goalName}". Modifying or deleting it will alter accumulated progress toward this goal.`);
      }

      // Check credit card impact
      const allAccounts = await this.db.getAll('accounts');
      const accMap = new Map(allAccounts.map(a => [a.id, a]));
      const targetAcc = accMap.get(existing.accountId || existing.toAccountId || existing.fromAccountId);
      if (targetAcc && targetAcc.type === 'credit_card') {
        consequences.push(`Modifying or deleting this transaction directly changes the credit card outstanding liability for "${targetAcc.name}".`);
      }

      return consequences;
    }

    /**
     * Update an existing transaction safely
     */
    async update(id, updates) {
      const existing = await this.getById(id);
      if (!existing) {
        throw new Error(`Transaction "${id}" not found.`);
      }

      const merged = {
        ...existing,
        ...updates,
        id // Must maintain stable ID!
      };

      const validation = await this.validate(merged, true);
      if (!validation.isValid) {
        throw new Error(validation.errors.join(' '));
      }

      merged.amount = Math.round(Number(merged.amount) * 100) / 100;
      merged.updatedAt = new Date().toISOString();

      await this.db.put('transactions', merged);

      // Re-check debt settlement if debt was involved
      const affectedDebtId = existing.debtId || merged.debtId;
      if (affectedDebtId) {
        await this._checkDebtSettlement(affectedDebtId);
      }

      return merged;
    }

    /**
     * Delete a transaction explicitly
     */
    async delete(id) {
      const existing = await this.getById(id);
      if (!existing) {
        throw new Error(`Transaction "${id}" not found.`);
      }

      // Retrospective entries are ordinary transactions after creation. Their
      // original balance offset remains as the reconciliation created at entry time.
      await this.db.delete('transactions', id);

      if (existing.debtId) {
        await this._checkDebtSettlement(existing.debtId);
      }

      return true;
    }

    /**
     * Check if a debt's calculated balance reached zero or needs reopening
     */
    async _checkDebtSettlement(debtId) {
      const debt = await this.db.get('debts', debtId);
      if (!debt) return;

      const allTx = await this.getAll();
      const calculatedDebts = window.CashbookCalculations.calculateDebts([debt], allTx);
      const calculated = calculatedDebts[0];

      if (calculated.outstanding <= 0 && debt.status === 'active') {
        debt.status = 'settled';
        debt.settlementReason = 'paid_in_full';
        debt.updatedAt = new Date().toISOString();
        await this.db.put('debts', debt);
      } else if (calculated.outstanding > 0 && debt.status === 'settled' && debt.settlementReason === 'paid_in_full') {
        // If a repayment was reduced or deleted, reopen settled debt if it was auto-settled
        debt.status = 'active';
        delete debt.settlementReason;
        debt.updatedAt = new Date().toISOString();
        await this.db.put('debts', debt);
      }
    }
  }

  window.CashbookTransactions = new TransactionManager();
})(window);
