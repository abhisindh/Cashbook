/**
 * js/categories.js - Category Entity Management
 * 
 * Handles income and expense categories with optional hierarchical parentId.
 * Enforces:
 * - Categories referenced by transactions cannot be physically deleted (archived active:false).
 * - Category type cannot be changed if historical transactions exist.
 */

(function(window) {
  'use strict';

  // Default starter category definitions for setup wizard
  const STARTER_CATEGORIES = [
    // Expenses
    { name: 'Food & Dining', type: 'expense', remark: 'Groceries, dining, and snacks' },
    { name: 'Outside Food', type: 'expense', remark: 'Restaurants, takeout, delivery' },
    { name: 'Rent & Housing', type: 'expense', remark: 'Room, hostel, maintenance' },
    { name: 'Utilities & Bills', type: 'expense', remark: 'Electricity, water, gas' },
    { name: 'Mobile & Internet', type: 'expense', remark: 'Phone recharges, broadband' },
    { name: 'Travel & Commute', type: 'expense', remark: 'Cab, bus, train, fuel' },
    { name: 'Subscriptions', type: 'expense', remark: 'Streaming, cloud, software' },
    { name: 'Shopping & Essentials', type: 'expense', remark: 'Clothing, household goods' },
    { name: 'Education & Books', type: 'expense', remark: 'Courses, books, institute fees' },
    { name: 'Healthcare', type: 'expense', remark: 'Medicines, consultations' },
    { name: 'Gifts & Family', type: 'expense', remark: 'Family support, festive gifts' },
    { name: 'Entertainment', type: 'expense', remark: 'Movies, outings, hobbies' },
    { name: 'Miscellaneous', type: 'expense', remark: 'Uncategorized daily expenses' },

    // Income
    { name: 'Salary / Stipend', type: 'income', remark: 'Monthly salary or fellowship' },
    { name: 'Freelance & Projects', type: 'income', remark: 'Consulting, side gigs' },
    { name: 'Interest & Returns', type: 'income', remark: 'Savings interest, dividends' },
    { name: 'Gifts & Reimbursements', type: 'income', remark: 'Incoming gifts or work claims' },
    { name: 'Other Income', type: 'income', remark: 'Miscellaneous inflows' }
  ];

  class CategoryManager {
    constructor() {
      this.db = window.CashbookDB;
    }

    getStarterCategories() {
      return STARTER_CATEGORIES;
    }

    async getAll(includeArchived = true) {
      const categories = await this.db.getAll('categories');
      if (includeArchived) return categories;
      return categories.filter(c => c.active);
    }

    async getById(id) {
      return await this.db.get('categories', id);
    }

    async createCategory(catData) {
      if (!catData.name || !catData.name.trim()) {
        throw new Error('Category name is required.');
      }
      if (!['income', 'expense'].includes(catData.type)) {
        throw new Error('Category type must be "income" or "expense".');
      }

      const id = this.db.generateId('cat');
      const category = {
        id,
        name: catData.name.trim(),
        type: catData.type,
        parentId: catData.parentId || null,
        active: catData.active !== false,
        remark: catData.remark ? catData.remark.trim() : '',
        createdAt: new Date().toISOString()
      };

      await this.db.add('categories', category);
      return category;
    }

    async updateCategory(id, updates) {
      const existing = await this.getById(id);
      if (!existing) {
        throw new Error(`Category with ID "${id}" not found.`);
      }

      // If updating type, verify no transactions exist for this category
      if (updates.type && updates.type !== existing.type) {
        const allTx = await this.db.getAll('transactions');
        const hasRefs = allTx.some(tx => tx.categoryId === id);
        if (hasRefs) {
          throw new Error('Cannot change category type because historical transactions exist for this category.');
        }
      }

      const updated = {
        ...existing,
        name: updates.name ? updates.name.trim() : existing.name,
        type: updates.type || existing.type,
        parentId: updates.parentId !== undefined ? (updates.parentId || null) : existing.parentId,
        active: updates.active !== undefined ? Boolean(updates.active) : existing.active,
        remark: updates.remark !== undefined ? updates.remark.trim() : existing.remark,
        updatedAt: new Date().toISOString()
      };

      await this.db.put('categories', updated);
      return updated;
    }

    async removeOrArchive(id) {
      const allTx = await this.db.getAll('transactions');
      const hasRefs = allTx.some(tx => tx.categoryId === id);

      if (hasRefs) {
        await this.updateCategory(id, { active: false });
        return { action: 'archived', message: 'Category has historical transactions. It has been archived instead of deleted.' };
      }

      // Check if it's a parent to any active categories
      const allCats = await this.getAll(true);
      const hasChildren = allCats.some(c => c.parentId === id);
      if (hasChildren) {
        await this.updateCategory(id, { active: false });
        return { action: 'archived', message: 'Category has child categories. It has been archived.' };
      }

      await this.db.delete('categories', id);
      return { action: 'deleted', message: 'Category has been permanently removed.' };
    }

    async reactivate(id) {
      return await this.updateCategory(id, { active: true });
    }
  }

  window.CashbookCategories = new CategoryManager();
})(window);
