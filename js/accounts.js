/**
 * js/accounts.js - Account Entity Management
 * 
 * Handles bank, cash, and credit_card accounts.
 * Enforces:
 * - Opening balance is represented by an adjustment transaction, not a mutable field.
 * - Referenced accounts are never physically deleted; they are archived/deactivated.
 * - Balances are always derived.
 */

(function(window) {
  'use strict';

  class AccountManager {
    constructor() {
      this.db = window.CashbookDB;
    }

    async getAll(includeArchived = true) {
      const accounts = await this.db.getAll('accounts');
      if (includeArchived) return accounts;
      return accounts.filter(acc => acc.active);
    }

    async getById(id) {
      return await this.db.get('accounts', id);
    }

    /**
     * Create account with optional opening balance.
     * Opening balance creates an adjustment transaction!
     */
    async createAccount(accountData, openingBalance = 0, openingDate = null) {
      if (!accountData.name || !accountData.name.trim()) {
        throw new Error('Account name is required.');
      }
      if (!['bank', 'cash', 'credit_card'].includes(accountData.type)) {
        throw new Error('Invalid account type. Allowed: bank, cash, credit_card.');
      }

      const id = this.db.generateId('acc');
      const account = {
        id,
        name: accountData.name.trim(),
        type: accountData.type,
        active: accountData.active !== false,
        creditLimit: accountData.type === 'credit_card' ? (Number(accountData.creditLimit) || 0) : null,
        remark: accountData.remark ? accountData.remark.trim() : '',
        createdAt: new Date().toISOString()
      };

      await this.db.add('accounts', account);

      // If opening balance is specified and non-zero, create an adjustment transaction
      const balanceNum = Number(openingBalance) || 0;
      if (balanceNum !== 0) {
        const date = openingDate || window.CashbookConfig.getTodayISO();
        const adjTx = {
          id: this.db.generateId('tx'),
          date,
          type: 'adjustment',
          amount: Math.abs(balanceNum),
          balanceDelta: balanceNum,
          openingBalance: true,
          accountId: id,
          remark: balanceNum > 0 ? 'Opening balance' : 'Opening negative balance',
          createdAt: new Date().toISOString()
        };
        await this.db.add('transactions', adjTx);
      }

      return account;
    }

    async updateAccount(id, updates) {
      const existing = await this.getById(id);
      if (!existing) {
        throw new Error(`Account with ID "${id}" not found.`);
      }
      if (updates.name !== undefined && !String(updates.name).trim()) {
        throw new Error('Account name is required.');
      }
      if (updates.type !== undefined && !['bank', 'cash', 'credit_card'].includes(updates.type)) {
        throw new Error('Invalid account type. Allowed: bank, cash, credit_card.');
      }

      const type = updates.type !== undefined ? updates.type : existing.type;

      const updated = {
        ...existing,
        name: updates.name ? updates.name.trim() : existing.name,
        type,
        active: updates.active !== undefined ? Boolean(updates.active) : existing.active,
        creditLimit: type === 'credit_card'
          ? (updates.creditLimit !== undefined ? (Number(updates.creditLimit) || 0) : (existing.type === 'credit_card' ? existing.creditLimit : 0))
          : null,
        remark: updates.remark !== undefined ? updates.remark.trim() : existing.remark,
        updatedAt: new Date().toISOString()
      };

      await this.db.put('accounts', updated);
      return updated;
    }

    async updateOpeningBalance(id, openingBalance) {
      const account = await this.getById(id);
      if (!account) throw new Error(`Account with ID "${id}" not found.`);
      const next = Number(openingBalance);
      if (!Number.isFinite(next)) throw new Error('Opening balance must be a valid number.');
      const txs = await this.db.getAll('transactions');
      const opening = txs.filter(tx => tx.accountId === id && tx.type === 'adjustment' &&
        (tx.openingBalance === true || tx.remark === 'Opening balance' || tx.remark === 'Opening negative balance'));
      const old = opening.reduce((sum, tx) => sum + (Number.isFinite(Number(tx.balanceDelta)) ? Number(tx.balanceDelta) :
        (tx.remark === 'Opening negative balance' ? -Number(tx.amount) : Number(tx.amount))), 0);
      const delta = Math.round((next - old) * 100) / 100;
      if (opening.length) {
        const primary = opening[0];
        primary.balanceDelta = Math.round((Number(primary.balanceDelta ?? (primary.remark === 'Opening negative balance' ? -primary.amount : primary.amount)) + delta) * 100) / 100;
        primary.amount = Math.abs(primary.balanceDelta);
        primary.remark = primary.balanceDelta < 0 ? 'Opening negative balance' : 'Opening balance';
        primary.openingBalance = true;
        await this.db.put('transactions', primary);
        for (const extra of opening.slice(1)) await this.db.delete('transactions', extra.id);
      } else if (delta !== 0) {
        await this.db.add('transactions', {
          id: this.db.generateId('tx'), date: window.CashbookConfig.getTodayISO(), type: 'adjustment',
          amount: Math.abs(delta), balanceDelta: delta, openingBalance: true, accountId: id,
          remark: delta < 0 ? 'Opening negative balance' : 'Opening balance', createdAt: new Date().toISOString()
        });
      }
      return { oldOpeningBalance: old, openingBalance: next };
    }

    /**
     * Safe archive or delete:
     * If transactions reference this account, archive it (active: false).
     * Only if ZERO transactions reference this account, allow permanent physical deletion.
     */
    async removeOrArchive(id) {
      const allTx = await this.db.getAll('transactions');
      const hasRefs = allTx.some(tx => 
        tx.accountId === id || tx.fromAccountId === id || tx.toAccountId === id
      );

      if (hasRefs) {
        // Archive instead
        await this.updateAccount(id, { active: false });
        return { action: 'archived', message: 'Account has historical transactions. It has been archived instead of deleted.' };
      }

      await this.db.delete('accounts', id);
      return { action: 'deleted', message: 'Account had no transactions and was permanently removed.' };
    }

    async reactivate(id) {
      return await this.updateAccount(id, { active: true });
    }
  }

  window.CashbookAccounts = new AccountManager();
})(window);
