/**
 * js/plans.js - Saving Plans, Savings Goals & Spending Limits Management
 * 
 * 1. Saving Plans: Monthly recurring allocation targets. Progress derived from tagged transfers.
 * 2. Savings Goals: Accumulation targets for specific objectives. Progress derived from tagged transfers.
 * 3. Spending Limits: Category budgets with historical period preservation.
 * 
 * NEVER creates transactions automatically.
 */

(function(window) {
  'use strict';

  class PlansManager {
    constructor() {
      this.db = window.CashbookDB;
    }

    // ==========================================
    // SAVING PLANS
    // ==========================================
    async getAllSavingPlans(includeArchived = true) {
      const plans = await this.db.getAll('savingPlans');
      if (includeArchived) return plans;
      return plans.filter(p => p.active);
    }

    async getSavingPlanById(id) {
      return await this.db.get('savingPlans', id);
    }

    async createSavingPlan(data) {
      if (!data.name || !data.name.trim()) {
        throw new Error('Saving plan name is required.');
      }
      const monthlyTarget = Number(data.monthlyTarget);
      if (isNaN(monthlyTarget) || monthlyTarget <= 0) {
        throw new Error('Monthly target must be greater than zero.');
      }

      const id = this.db.generateId('sp');
      const plan = {
        id,
        name: data.name.trim(),
        monthlyTarget: Math.round(monthlyTarget * 100) / 100,
        startDate: data.startDate || window.CashbookConfig.getTodayISO(),
        endDate: data.endDate || null,
        active: data.active !== false,
        remark: data.remark ? data.remark.trim() : '',
        createdAt: new Date().toISOString()
      };

      await this.db.add('savingPlans', plan);
      return plan;
    }

    async updateSavingPlan(id, updates) {
      const existing = await this.getSavingPlanById(id);
      if (!existing) throw new Error(`Saving plan "${id}" not found.`);
      if (updates.name !== undefined && !updates.name.trim()) throw new Error('Saving plan name is required.');
      if (updates.monthlyTarget !== undefined && (!Number.isFinite(Number(updates.monthlyTarget)) || Number(updates.monthlyTarget) <= 0)) throw new Error('Monthly target must be greater than zero.');

      const updated = {
        ...existing,
        ...updates,
        id,
        monthlyTarget: updates.monthlyTarget !== undefined ? (Math.round(Number(updates.monthlyTarget) * 100) / 100) : existing.monthlyTarget,
        updatedAt: new Date().toISOString()
      };

      await this.db.put('savingPlans', updated);
      return updated;
    }

    async removeSavingPlan(id) {
      const allTx = await this.db.getAll('transactions');
      const hasRefs = allTx.some(tx => tx.savingPlanId === id);

      if (hasRefs) {
        await this.updateSavingPlan(id, { active: false });
        return { action: 'archived', message: 'Saving plan has historical savings transfers. It has been archived.' };
      }

      await this.db.delete('savingPlans', id);
      return { action: 'deleted', message: 'Saving plan deleted.' };
    }

    // ==========================================
    // SAVINGS GOALS
    // ==========================================
    async getAllSavingsGoals(includeArchived = true) {
      const goals = await this.db.getAll('savingsGoals');
      if (includeArchived) return goals;
      return goals.filter(g => g.active);
    }

    async getSavingsGoalById(id) {
      return await this.db.get('savingsGoals', id);
    }

    async createSavingsGoal(data) {
      if (!data.name || !data.name.trim()) {
        throw new Error('Goal name is required.');
      }
      const targetAmount = Number(data.targetAmount);
      if (isNaN(targetAmount) || targetAmount <= 0) {
        throw new Error('Target amount must be greater than zero.');
      }

      const id = this.db.generateId('goal');
      const goal = {
        id,
        name: data.name.trim(),
        targetAmount: Math.round(targetAmount * 100) / 100,
        targetDate: data.targetDate || null,
        active: data.active !== false,
        remark: data.remark ? data.remark.trim() : '',
        createdAt: new Date().toISOString()
      };

      await this.db.add('savingsGoals', goal);
      return goal;
    }

    async updateSavingsGoal(id, updates) {
      const existing = await this.getSavingsGoalById(id);
      if (!existing) throw new Error(`Savings goal "${id}" not found.`);
      if (updates.name !== undefined && !updates.name.trim()) throw new Error('Goal name is required.');
      if (updates.targetAmount !== undefined && (!Number.isFinite(Number(updates.targetAmount)) || Number(updates.targetAmount) <= 0)) throw new Error('Target amount must be greater than zero.');

      const updated = {
        ...existing,
        ...updates,
        id,
        targetAmount: updates.targetAmount !== undefined ? (Math.round(Number(updates.targetAmount) * 100) / 100) : existing.targetAmount,
        updatedAt: new Date().toISOString()
      };

      await this.db.put('savingsGoals', updated);
      return updated;
    }

    async removeSavingsGoal(id) {
      const allTx = await this.db.getAll('transactions');
      const hasRefs = allTx.some(tx => tx.savingsGoalId === id);

      if (hasRefs) {
        await this.updateSavingsGoal(id, { active: false });
        return { action: 'archived', message: 'Goal has historical transfers. It has been archived.' };
      }

      await this.db.delete('savingsGoals', id);
      return { action: 'deleted', message: 'Goal deleted.' };
    }

    // ==========================================
    // SPENDING LIMITS (BUDGETS)
    // ==========================================
    async getAllSpendingLimits(includeArchived = true) {
      const limits = await this.db.getAll('spendingLimits');
      if (includeArchived) return limits;
      return limits.filter(l => l.active);
    }

    async getSpendingLimitById(id) {
      return await this.db.get('spendingLimits', id);
    }

    async createSpendingLimit(data) {
      if (!data.categoryId) {
        throw new Error('Category is required for spending limit.');
      }
      const amount = Number(data.amount);
      if (isNaN(amount) || amount <= 0) {
        throw new Error('Spending limit amount must be greater than zero.');
      }

      const id = this.db.generateId('limit');
      const limit = {
        id,
        categoryId: data.categoryId,
        amount: Math.round(amount * 100) / 100,
        period: data.period || 'monthly',
        startDate: data.startDate || `${window.CashbookConfig.getTodayISO().substring(0, 7)}-01`,
        endDate: data.endDate || null,
        active: data.active !== false,
        createdAt: new Date().toISOString()
      };

      await this.db.add('spendingLimits', limit);
      return limit;
    }

    async updateSpendingLimit(id, updates) {
      const existing = await this.getSpendingLimitById(id);
      if (!existing) throw new Error(`Spending limit "${id}" not found.`);

      const updated = {
        ...existing,
        ...updates,
        id,
        amount: updates.amount !== undefined ? (Math.round(Number(updates.amount) * 100) / 100) : existing.amount,
        updatedAt: new Date().toISOString()
      };

      await this.db.put('spendingLimits', updated);
      return updated;
    }

    async reviseSpendingLimit(id, data) {
      const existing = await this.getSpendingLimitById(id);
      if (!existing) throw new Error(`Spending limit "${id}" not found.`);
      if (!data.startDate || data.startDate <= existing.startDate) throw new Error('The revised limit must start after the existing limit began, so past reports remain unchanged.');
      const previousDay = new Date(`${data.startDate}T00:00:00`);
      previousDay.setDate(previousDay.getDate() - 1);
      const endDate = `${previousDay.getFullYear()}-${String(previousDay.getMonth() + 1).padStart(2, '0')}-${String(previousDay.getDate()).padStart(2, '0')}`;
      const replacement = { categoryId: data.categoryId, amount: data.amount, period: existing.period, startDate: data.startDate };
      const newLimit = await this.createSpendingLimit(replacement);
      await this.updateSpendingLimit(id, { active: false, endDate });
      return newLimit;
    }

    async removeSpendingLimit(id) {
      const existing = await this.getSpendingLimitById(id);
      if (!existing) return { action: 'deleted', message: 'Spending limit was already removed.' };
      const today = window.CashbookConfig.getTodayISO();
      if (today < existing.startDate) {
        await this.db.delete('spendingLimits', id);
        return { action: 'deleted', message: 'Future spending limit deleted.' };
      }
      const endDate = today;
      await this.updateSpendingLimit(id, { active: false, endDate });
      return { action: 'archived', message: 'Spending limit stopped. Its past reporting history is preserved.' };
    }
  }

  window.CashbookPlans = new PlansManager();
})(window);
