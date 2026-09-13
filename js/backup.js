/**
 * js/backup.js - Complete Database Backup & Disaster Recovery Restore
 * 
 * Generates portable, complete JSON backup across all 9 stores + config.
 * Provides safe verification and explicit confirmation modals for restore operations.
 */

(function(window) {
  'use strict';

  class BackupManager {
    constructor() {
      this.db = window.CashbookDB;
    }

    /**
     * Generate complete database backup JSON file and initiate download
     */
    async exportFullBackup() {
      const dump = await this.db.exportAllData();

      // Include lightweight localStorage configuration
      dump.config = window.CashbookConfig.config;

      const jsonStr = JSON.stringify(dump, null, 2);
      const blob = new Blob([jsonStr], { type: 'application/json;charset=utf-8;' });
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      const dateStr = window.CashbookConfig.getTodayISO();

      link.setAttribute('href', url);
      link.setAttribute('download', `cashbook_backup_${dateStr}.json`);
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
      URL.revokeObjectURL(url);

      // Record last backup date in configuration
      window.CashbookConfig.set('lastBackupDate', new Date().toISOString());

      return dump.metadata;
    }

    /**
     * Inspect and validate backup file content before attempting restore
     */
    validateBackupPayload(jsonText) {
      let parsed;
      try {
        parsed = JSON.parse(jsonText);
      } catch (e) {
        throw new Error('Invalid JSON file format. File could not be parsed.');
      }

      if (!parsed || !parsed.stores || typeof parsed.stores !== 'object') {
        throw new Error('Incompatible backup file: missing "stores" data object.');
      }

      const requiredStores = [
        'accounts',
        'categories',
        'transactions',
        'recurringRules',
        'debts',
        'savingPlans',
        'savingsGoals',
        'spendingLimits',
        'notifications'
      ];

      const summary = {
        app: parsed.metadata ? parsed.metadata.app : 'Unknown',
        exportedAt: parsed.metadata ? parsed.metadata.exportedAt : 'Unknown',
        counts: {}
      };

      for (const storeName of requiredStores) {
        if (!Array.isArray(parsed.stores[storeName])) {
          throw new Error(`Corrupted backup file: store "${storeName}" is missing or not an array.`);
        }
        summary.counts[storeName] = parsed.stores[storeName].length;
      }

      return {
        isValid: true,
        summary,
        data: parsed
      };
    }

    /**
     * Execute full database replacement
     * FUNDAMENTAL: Must be called only after user has explicitly confirmed the destructive action!
     */
    async executeRestore(validatedData) {
      if (!validatedData || !validatedData.stores) {
        throw new Error('Cannot execute restore without valid backup data.');
      }

      // 1. Restore IndexedDB stores
      await this.db.restoreAllData(validatedData);

      // 2. Restore config if present
      if (validatedData.config && typeof validatedData.config === 'object') {
        window.CashbookConfig.update(validatedData.config);
      }

      return true;
    }
  }

  window.CashbookBackup = new BackupManager();
})(window);
