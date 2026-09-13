/**
 * js/recurring.js - Recurring Rules Engine
 * 
 * Manages recurring expectations (stipends, rent, subscriptions).
 * 
 * FUNDAMENTAL RULE:
 * A recurring rule must NEVER automatically create a transaction.
 * It only creates actionable notifications when due.
 */

(function(window) {
  'use strict';

  class RecurringManager {
    constructor() {
      this.db = window.CashbookDB;
    }

    async getAll(includeInactive = true) {
      const rules = await this.db.getAll('recurringRules');
      if (includeInactive) return rules;
      return rules.filter(r => r.active);
    }

    async getById(id) {
      return await this.db.get('recurringRules', id);
    }

    /**
     * Compute next occurrence date (YYYY-MM-DD) based on frequency and base date
     */
    computeNextDate(frequency, baseDateStr, dayOfMonth = null, dayOfWeek = null) {
      const parts = baseDateStr.split('-');
      let year = parseInt(parts[0], 10);
      let month = parseInt(parts[1], 10) - 1; // 0-11
      let day = parseInt(parts[2], 10);

      const d = new Date(year, month, day);

      if (frequency === 'weekly') {
        d.setDate(d.getDate() + 7);
      } else if (frequency === 'monthly') {
        // Increment month
        let targetMonth = month + 1;
        let targetYear = year;
        if (targetMonth > 11) {
          targetMonth = 0;
          targetYear++;
        }
        const targetDay = dayOfMonth || day;
        const daysInTargetMonth = new Date(targetYear, targetMonth + 1, 0).getDate();
        d.setFullYear(targetYear);
        d.setMonth(targetMonth);
        d.setDate(Math.min(targetDay, daysInTargetMonth));
      } else if (frequency === 'yearly') {
        d.setFullYear(year + 1);
      }

      const y = d.getFullYear();
      const m = String(d.getMonth() + 1).padStart(2, '0');
      const dayStr = String(d.getDate()).padStart(2, '0');
      return `${y}-${m}-${dayStr}`;
    }

    async createRule(data) {
      if (!data.name || !data.name.trim()) {
        throw new Error('Recurring rule name is required.');
      }
      const amount = Number(data.amount);
      if (isNaN(amount) || amount <= 0) {
        throw new Error('Amount must be greater than zero.');
      }
      if (!['weekly', 'monthly', 'yearly'].includes(data.frequency)) {
        throw new Error('Frequency must be weekly, monthly, or yearly.');
      }
      if (!data.startDate || !/^\d{4}-\d{2}-\d{2}$/.test(data.startDate)) {
        throw new Error('Valid start date (YYYY-MM-DD) is required.');
      }

      const id = this.db.generateId('rec');
      const rule = {
        id,
        name: data.name.trim(),
        type: data.type || 'expense', // 'income' | 'expense' | 'transfer'
        amount: Math.round(amount * 100) / 100,
        accountId: data.accountId || null,
        toAccountId: data.toAccountId || null,
        categoryId: data.categoryId || null,
        frequency: data.frequency,
        dayOfMonth: data.frequency === 'monthly' ? (parseInt(data.dayOfMonth, 10) || parseInt(data.startDate.split('-')[2], 10)) : null,
        dayOfWeek: data.frequency === 'weekly' ? (parseInt(data.dayOfWeek, 10) || null) : null,
        startDate: data.startDate,
        endDate: data.endDate || null,
        nextOccurrence: data.nextOccurrence || data.startDate,
        active: data.active !== false,
        remark: data.remark ? data.remark.trim() : '',
        createdAt: new Date().toISOString()
      };

      await this.db.add('recurringRules', rule);
      return rule;
    }

    async updateRule(id, updates) {
      const existing = await this.getById(id);
      if (!existing) {
        throw new Error(`Recurring rule "${id}" not found.`);
      }

      const updated = {
        ...existing,
        ...updates,
        id,
        amount: updates.amount !== undefined ? (Math.round(Number(updates.amount) * 100) / 100) : existing.amount,
        updatedAt: new Date().toISOString()
      };

      await this.db.put('recurringRules', updated);
      return updated;
    }

    async deleteRule(id) {
      await this.db.delete('recurringRules', id);
      return true;
    }

    /**
     * Advance next occurrence after a recurring event has been processed or skipped
     */
    async advanceOccurrence(id) {
      const rule = await this.getById(id);
      if (!rule) return;

      const nextDate = this.computeNextDate(rule.frequency, rule.nextOccurrence, rule.dayOfMonth, rule.dayOfWeek);

      if (rule.endDate && nextDate > rule.endDate) {
        // Past end date, deactivate
        await this.updateRule(id, { active: false, nextOccurrence: nextDate });
      } else {
        await this.updateRule(id, { nextOccurrence: nextDate });
      }
    }
  }

  window.CashbookRecurring = new RecurringManager();
})(window);
