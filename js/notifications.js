/**
 * js/notifications.js - Persistent Notification & Inbox System
 * 
 * Manages recommendations, reminders, alerts, and forecasts.
 * 
 * FUNDAMENTAL RULE:
 * A notification is NOT financial data and must NEVER itself affect financial calculations.
 * Dismissing, snoozing, or viewing a notification NEVER changes financial data.
 */

(function(window) {
  'use strict';

  class NotificationManager {
    constructor() {
      this.db = window.CashbookDB;
      this.listeners = new Set();
    }

    subscribe(listener) {
      this.listeners.add(listener);
      return () => this.listeners.delete(listener);
    }

    _notify() {
      for (const listener of this.listeners) {
        try {
          listener();
        } catch (e) {
          console.error('Notification listener error:', e);
        }
      }
    }

    async getAll() {
      const list = await this.db.getAll('notifications');
      return list.sort((a, b) => (b.createdAt || '').localeCompare(a.createdAt || ''));
    }

    async getActive() {
      const all = await this.getAll();
      const nowISO = new Date().toISOString();
      const todayISO = window.CashbookConfig.getTodayISO();

      return all.filter(n => {
        if (n.status === 'resolved' || n.status === 'dismissed' || n.status === 'expired') {
          return false;
        }
        if (n.status === 'snoozed' && n.snoozedUntil && n.snoozedUntil > todayISO) {
          return false;
        }
        return true;
      });
    }

    async getUnreadCount() {
      const active = await this.getActive();
      return active.length;
    }

    /**
     * Create notification with deduplication key guard
     */
    async createNotification(data) {
      if (!data.title || !data.deduplicationKey) {
        throw new Error('Title and deduplicationKey are required.');
      }

      // Check if active or resolved notification with this key already exists
      const existingList = await this.db.getByIndex('notifications', 'deduplicationKey', data.deduplicationKey);
      if (existingList.length > 0) {
        // Notification already exists
        const existing = existingList[0];
        // If it was snoozed or pending, keep it; do not spam
        return existing;
      }

      const id = this.db.generateId('notif');
      const notif = {
        id,
        type: data.type || 'INFO', // 'INFO' | 'SUGGESTION' | 'REMINDER' | 'ALERT'
        title: data.title,
        message: data.message,
        sourceType: data.sourceType || 'system',
        sourceId: data.sourceId || null,
        status: 'pending', // 'pending' | 'snoozed' | 'dismissed' | 'resolved' | 'expired'
        priority: data.priority || 'normal', // 'low' | 'normal' | 'high' | 'critical'
        createdAt: new Date().toISOString(),
        dueAt: data.dueAt || null,
        snoozedUntil: null,
        resolvedAt: null,
        deduplicationKey: data.deduplicationKey,
        payload: data.payload || null
      };

      await this.db.add('notifications', notif);
      this._notify();
      return notif;
    }

    async resolve(id) {
      const notif = await this.db.get('notifications', id);
      if (!notif) return;

      notif.status = 'resolved';
      notif.resolvedAt = new Date().toISOString();
      await this.db.put('notifications', notif);
      this._notify();
      return notif;
    }

    async dismiss(id) {
      const notif = await this.db.get('notifications', id);
      if (!notif) return;

      notif.status = 'dismissed';
      notif.dismissedAt = new Date().toISOString();
      await this.db.put('notifications', notif);
      this._notify();
      return notif;
    }

    async snooze(id, days = 1) {
      const notif = await this.db.get('notifications', id);
      if (!notif) return;

      const d = new Date();
      d.setDate(d.getDate() + days);
      const y = d.getFullYear();
      const m = String(d.getMonth() + 1).padStart(2, '0');
      const dayStr = String(d.getDate()).padStart(2, '0');

      notif.status = 'snoozed';
      notif.snoozedUntil = `${y}-${m}-${dayStr}`;
      await this.db.put('notifications', notif);
      this._notify();
      return notif;
    }

    async markDelayed(id) {
      const notif = await this.db.get('notifications', id);
      if (!notif) return;

      notif.status = 'snoozed';
      // Postpone for 2 days
      const d = new Date();
      d.setDate(d.getDate() + 2);
      const y = d.getFullYear();
      const m = String(d.getMonth() + 1).padStart(2, '0');
      const dayStr = String(d.getDate()).padStart(2, '0');

      notif.snoozedUntil = `${y}-${m}-${dayStr}`;
      notif.message = (notif.message || '') + ' (Marked as delayed / not yet received)';
      await this.db.put('notifications', notif);
      this._notify();
      return notif;
    }

    /**
     * Run all background check triggers (evaluation only, ZERO financial mutation)
     */
    async evaluateTriggers() {
      const todayISO = window.CashbookConfig.getTodayISO();
      const currentMonth = todayISO.substring(0, 7);

      // 1. Recurring Rules
      const rules = await this.db.getAll('recurringRules');
      for (const rule of rules) {
        if (rule.active && rule.nextOccurrence && rule.nextOccurrence <= todayISO) {
          const formattedAmt = window.CashbookConfig.formatCurrency(rule.amount);
          await this.createNotification({
            type: 'REMINDER',
            title: `${rule.name} expected`,
            message: `${formattedAmt} expected on ${window.CashbookConfig.formatDate(rule.nextOccurrence)}.`,
            sourceType: 'recurring',
            sourceId: rule.id,
            priority: 'normal',
            dueAt: rule.nextOccurrence,
            deduplicationKey: `recurring:${rule.id}:${rule.nextOccurrence}`,
            payload: {
              ruleId: rule.id,
              type: rule.type,
              amount: rule.amount,
              accountId: rule.accountId,
              toAccountId: rule.toAccountId,
              categoryId: rule.categoryId,
              date: rule.nextOccurrence,
              remark: `Recurring: ${rule.name}`
            }
          });
        }
      }

      // 2. Debts with Repayment Plans
      const debts = await this.db.getAll('debts');
      const allTx = await this.db.getAll('transactions');
      const calculatedDebts = window.CashbookCalculations.calculateDebts(debts, allTx);

      for (const debt of calculatedDebts) {
        if (debt.derivedStatus === 'settled' || !debt.repaymentPlan) continue;
        const plan = debt.repaymentPlan;
        if (plan.installmentAmount > 0 && plan.startDate && plan.startDate <= todayISO) {
          const directionText = debt.direction === 'lent' ? 'Repayment due from' : 'Repayment due to';
          const formattedAmt = window.CashbookConfig.formatCurrency(plan.installmentAmount);
          await this.createNotification({
            type: 'REMINDER',
            title: `${directionText} ${debt.person}`,
            message: `Expected installment of ${formattedAmt} (Remaining: ${window.CashbookConfig.formatCurrency(debt.outstanding)})`,
            sourceType: 'debt',
            sourceId: debt.id,
            priority: 'normal',
            dueAt: todayISO,
            deduplicationKey: `debt:${debt.id}:${currentMonth}`,
            payload: {
              debtId: debt.id,
              person: debt.person,
              direction: debt.direction,
              amount: plan.installmentAmount,
              date: todayISO
            }
          });
        }
      }

      // 3. Budgets / Spending Limits Exceeded
      const limits = await this.db.getAll('spendingLimits');
      const categories = await this.db.getAll('categories');
      const budgetUsages = window.CashbookCalculations.calculateBudgetUsage(limits, allTx, categories, currentMonth);

      for (const budget of budgetUsages) {
        if (budget.isOverBudget) {
          const overAmt = window.CashbookConfig.formatCurrency(budget.overLimit);
          const limitAmt = window.CashbookConfig.formatCurrency(budget.limitAmount);
          await this.createNotification({
            type: 'ALERT',
            title: `Budget exceeded: ${budget.categoryName}`,
            message: `Spent ${window.CashbookConfig.formatCurrency(budget.spent)} of ${limitAmt} limit (${overAmt} over budget).`,
            sourceType: 'spending_limit',
            sourceId: budget.id,
            priority: 'high',
            dueAt: todayISO,
            deduplicationKey: `budget:over:${budget.id}:${currentMonth}`,
            payload: { budgetId: budget.id, categoryId: budget.categoryId }
          });
        }
      }

      // 4. Backup Reminders
      const lastBackup = window.CashbookConfig.get('lastBackupDate');
      const reminderDays = window.CashbookConfig.get('backupReminderDays') || 30;
      let shouldRemindBackup = false;

      if (!lastBackup) {
        // If there are transactions and no backup ever recorded
        if (allTx.length > 5) {
          shouldRemindBackup = true;
        }
      } else {
        const lastDate = new Date(lastBackup);
        const daysSince = Math.floor((Date.now() - lastDate.getTime()) / (1000 * 60 * 60 * 24));
        if (daysSince >= reminderDays) {
          shouldRemindBackup = true;
        }
      }

      if (shouldRemindBackup) {
        await this.createNotification({
          type: 'SUGGESTION',
          title: 'Backup recommended',
          message: `It has been over ${reminderDays} days since your last full database backup. Safeguard your financial data.`,
          sourceType: 'backup',
          sourceId: 'backup_check',
          priority: 'normal',
          dueAt: todayISO,
          deduplicationKey: `backup:reminder:${todayISO.substring(0, 7)}`,
          payload: { action: 'open_backup' }
        });
      }
    }
  }

  window.CashbookNotifications = new NotificationManager();
})(window);
