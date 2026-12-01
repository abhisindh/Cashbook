/**
 * js/debts.js - Debt & Loan Management (Receivables & Payables)
 * 
 * Supports:
 * 1. Money user lends to others (Receivable asset, not an expense)
 * 2. Money user borrows from others (Payable liability, not income)
 * 
 * Outstanding amount is ALWAYS derived from transactions.
 * Repayment plans generate notifications, NEVER transactions.
 */

(function(window) {
  'use strict';

  class DebtManager {
    constructor() {
      this.db = window.CashbookDB;
    }

    async getAll() {
      return await this.db.getAll('debts');
    }

    async getById(id) {
      return await this.db.get('debts', id);
    }

    async updateDebt(id, updates) {
      const debt = await this.getById(id);
      if (!debt) throw new Error('Debt not found.');
      const allTx = await this.db.getAll('transactions');
      const repayments = allTx.filter(tx => tx.debtId === id && tx.type === 'debt_repayment').reduce((sum, tx) => sum + (Number(tx.amount) || 0), 0);
      const principal = Number(updates.principal);
      if (!Number.isFinite(principal) || principal <= 0) throw new Error('Principal must be greater than zero.');
      if (principal < repayments) throw new Error('Principal cannot be less than repayments already recorded.');
      if (!updates.person || !updates.person.trim()) throw new Error('Person name is required.');
      if (!updates.startDate || !/^\d{4}-\d{2}-\d{2}$/.test(updates.startDate)) throw new Error('Valid start date is required.');
      const updated = { ...debt, person: updates.person.trim(), principal: Math.round(principal * 100) / 100, startDate: updates.startDate, remark: updates.remark ? updates.remark.trim() : '', updatedAt: new Date().toISOString() };
      await this.db.put('debts', updated);
      const initial = allTx.find(tx => tx.debtId === id && ['debt_lend', 'debt_borrow'].includes(tx.type));
      if (initial) await this.db.put('transactions', {
        ...initial,
        amount: updated.principal,
        date: updated.startDate,
        remark: updated.remark || `${debt.direction === 'lent' ? 'Lent money to' : 'Borrowed money from'} ${updated.person}`
      });
      if (principal > debt.principal && principal > repayments && debt.status === 'settled') {
        updated.status = 'active'; delete updated.settlementReason; delete updated.settlementNote; delete updated.settledAt;
        await this.db.put('debts', updated);
      }
      return updated;
    }

    async deleteDebt(id) {
      const db = await this.db.getDb();
      const [transactions, notifications] = await Promise.all([this.db.getAll('transactions'), this.db.getAll('notifications')]);
      const tx = db.transaction(['debts', 'transactions', 'notifications'], 'readwrite');
      tx.objectStore('debts').delete(id);
      transactions.filter(item => item.debtId === id).forEach(item => tx.objectStore('transactions').delete(item.id));
      notifications.filter(item => item.sourceType === 'debt' && item.sourceId === id).forEach(item => tx.objectStore('notifications').delete(item.id));
      await new Promise((resolve, reject) => { tx.oncomplete = resolve; tx.onerror = () => reject(tx.error); tx.onabort = () => reject(tx.error || new Error('Debt deletion failed.')); });
    }

    /**
     * Create a new debt and its initial financial transaction in one explicit user-confirmed workflow.
     */
    async createDebt(debtData, initialAccountData = null) {
      if (!debtData.person || !debtData.person.trim()) {
        throw new Error('Person name is required.');
      }
      if (!['lent', 'borrowed'].includes(debtData.direction)) {
        throw new Error('Debt direction must be "lent" or "borrowed".');
      }
      const principal = Number(debtData.principal);
      if (isNaN(principal) || principal <= 0) {
        throw new Error('Principal amount must be greater than zero.');
      }
      if (!debtData.startDate || !/^\d{4}-\d{2}-\d{2}$/.test(debtData.startDate)) {
        throw new Error('Valid start date is required.');
      }

      const debtId = this.db.generateId('debt');
      const debt = {
        id: debtId,
        person: debtData.person.trim(),
        direction: debtData.direction,
        principal: Math.round(principal * 100) / 100,
        startDate: debtData.startDate,
        status: 'active',
        repaymentPlan: debtData.repaymentPlan ? {
          frequency: debtData.repaymentPlan.frequency || 'monthly',
          installmentAmount: Number(debtData.repaymentPlan.installmentAmount) || 0,
          startDate: debtData.repaymentPlan.startDate || debtData.startDate
        } : null,
        remark: debtData.remark ? debtData.remark.trim() : '',
        createdAt: new Date().toISOString()
      };

      await this.db.add('debts', debt);

      // Create initial lending or borrowing transaction if an account was selected
      if (initialAccountData && initialAccountData.accountId) {
        const txType = debt.direction === 'lent' ? 'debt_lend' : 'debt_borrow';
        const txData = {
          id: this.db.generateId('tx'),
          date: debt.startDate,
          type: txType,
          amount: debt.principal,
          fromAccountId: debt.direction === 'lent' ? initialAccountData.accountId : null,
          toAccountId: debt.direction === 'borrowed' ? initialAccountData.accountId : null,
          debtId: debtId,
          remark: initialAccountData.remark || (debt.direction === 'lent' ? `Lent money to ${debt.person}` : `Borrowed money from ${debt.person}`),
          createdAt: new Date().toISOString()
        };

        await this.db.add('transactions', txData);
      }

      return debt;
    }

    /**
     * Record a repayment explicitly against an existing debt
     */
    async recordRepayment(debtId, repaymentData) {
      const debt = await this.getById(debtId);
      if (!debt) {
        throw new Error(`Debt with ID "${debtId}" not found.`);
      }

      const amount = Number(repaymentData.amount);
      if (isNaN(amount) || amount <= 0) {
        throw new Error('Repayment amount must be greater than zero.');
      }

      // Check current calculated outstanding
      const allTx = await this.db.getAll('transactions');
      const calculated = window.CashbookCalculations.calculateDebts([debt], allTx)[0];

      if (amount > calculated.outstanding) {
        if (!repaymentData.allowOverpayment) {
          throw new Error(`Repayment amount (${amount}) exceeds remaining outstanding balance (${calculated.outstanding}). Use explicit settlement if settling in full.`);
        }
      }

      const tx = {
        id: this.db.generateId('tx'),
        date: repaymentData.date || window.CashbookConfig.getTodayISO(),
        type: 'debt_repayment',
        amount: Math.round(amount * 100) / 100,
        debtId: debtId,
        fromAccountId: debt.direction === 'borrowed' ? repaymentData.accountId : null,
        toAccountId: debt.direction === 'lent' ? repaymentData.accountId : null,
        remark: repaymentData.remark ? repaymentData.remark.trim() : `Repayment for debt with ${debt.person}`,
        createdAt: new Date().toISOString()
      };

      await window.CashbookTransactions.create(tx);
      return tx;
    }

    /**
     * Settle a debt manually when an outstanding balance remains (e.g. forgiven or written off)
     */
    async settleDebtManually(debtId, reason, note = '') {
      const debt = await this.getById(debtId);
      if (!debt) {
        throw new Error(`Debt "${debtId}" not found.`);
      }

      if (!['forgiven', 'written_off', 'other'].includes(reason)) {
        throw new Error('Settlement reason must be "forgiven", "written_off", or "other".');
      }

      debt.status = 'settled';
      debt.settlementReason = reason;
      debt.settlementNote = note ? note.trim() : '';
      debt.settledAt = new Date().toISOString();
      debt.updatedAt = new Date().toISOString();

      await this.db.put('debts', debt);
      return debt;
    }

    /**
     * Reopen a settled debt
     */
    async reopenDebt(debtId) {
      const debt = await this.getById(debtId);
      if (!debt) throw new Error('Debt not found.');

      debt.status = 'active';
      delete debt.settlementReason;
      delete debt.settlementNote;
      delete debt.settledAt;
      debt.updatedAt = new Date().toISOString();

      await this.db.put('debts', debt);
      return debt;
    }
  }

  window.CashbookDebts = new DebtManager();
})(window);
