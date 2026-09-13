/**
 * js/database.js - IndexedDB Database Engine with Versioning & Migrations
 * 
 * Manages the single authoritative IndexedDB database for Cashbook.
 * 9 required object stores with comprehensive indexes and safe migration pipeline.
 */

(function(window) {
  'use strict';

  const DB_NAME = 'CashbookDB';
  const DB_VERSION = 1;

  // Schema migrations definition
  const MIGRATIONS = [
    {
      version: 1,
      description: 'Initial schema with 9 stores and indexes',
      upgrade: function(db, transaction) {
        // 1. accounts
        if (!db.objectStoreNames.contains('accounts')) {
          const store = db.createObjectStore('accounts', { keyPath: 'id' });
          store.createIndex('name', 'name', { unique: false });
          store.createIndex('type', 'type', { unique: false });
          store.createIndex('active', 'active', { unique: false });
        }

        // 2. categories
        if (!db.objectStoreNames.contains('categories')) {
          const store = db.createObjectStore('categories', { keyPath: 'id' });
          store.createIndex('name', 'name', { unique: false });
          store.createIndex('type', 'type', { unique: false });
          store.createIndex('parentId', 'parentId', { unique: false });
          store.createIndex('active', 'active', { unique: false });
        }

        // 3. transactions
        if (!db.objectStoreNames.contains('transactions')) {
          const store = db.createObjectStore('transactions', { keyPath: 'id' });
          store.createIndex('date', 'date', { unique: false });
          store.createIndex('type', 'type', { unique: false });
          store.createIndex('accountId', 'accountId', { unique: false });
          store.createIndex('fromAccountId', 'fromAccountId', { unique: false });
          store.createIndex('toAccountId', 'toAccountId', { unique: false });
          store.createIndex('categoryId', 'categoryId', { unique: false });
          store.createIndex('debtId', 'debtId', { unique: false });
          store.createIndex('recurringRuleId', 'recurringRuleId', { unique: false });
          store.createIndex('savingPlanId', 'savingPlanId', { unique: false });
          store.createIndex('savingsGoalId', 'savingsGoalId', { unique: false });
        }

        // 4. recurringRules
        if (!db.objectStoreNames.contains('recurringRules')) {
          const store = db.createObjectStore('recurringRules', { keyPath: 'id' });
          store.createIndex('frequency', 'frequency', { unique: false });
          store.createIndex('nextOccurrence', 'nextOccurrence', { unique: false });
          store.createIndex('active', 'active', { unique: false });
        }

        // 5. debts
        if (!db.objectStoreNames.contains('debts')) {
          const store = db.createObjectStore('debts', { keyPath: 'id' });
          store.createIndex('person', 'person', { unique: false });
          store.createIndex('direction', 'direction', { unique: false });
          store.createIndex('status', 'status', { unique: false });
          store.createIndex('startDate', 'startDate', { unique: false });
        }

        // 6. savingPlans
        if (!db.objectStoreNames.contains('savingPlans')) {
          const store = db.createObjectStore('savingPlans', { keyPath: 'id' });
          store.createIndex('active', 'active', { unique: false });
          store.createIndex('startDate', 'startDate', { unique: false });
        }

        // 7. savingsGoals
        if (!db.objectStoreNames.contains('savingsGoals')) {
          const store = db.createObjectStore('savingsGoals', { keyPath: 'id' });
          store.createIndex('targetDate', 'targetDate', { unique: false });
          store.createIndex('active', 'active', { unique: false });
        }

        // 8. spendingLimits
        if (!db.objectStoreNames.contains('spendingLimits')) {
          const store = db.createObjectStore('spendingLimits', { keyPath: 'id' });
          store.createIndex('categoryId', 'categoryId', { unique: false });
          store.createIndex('period', 'period', { unique: false });
          store.createIndex('active', 'active', { unique: false });
          store.createIndex('startDate', 'startDate', { unique: false });
        }

        // 9. notifications
        if (!db.objectStoreNames.contains('notifications')) {
          const store = db.createObjectStore('notifications', { keyPath: 'id' });
          store.createIndex('status', 'status', { unique: false });
          store.createIndex('dueAt', 'dueAt', { unique: false });
          store.createIndex('sourceType', 'sourceType', { unique: false });
          store.createIndex('sourceId', 'sourceId', { unique: false });
          store.createIndex('deduplicationKey', 'deduplicationKey', { unique: false });
        }
      }
    }
  ];

  class DatabaseManager {
    constructor() {
      this.db = null;
      this.initPromise = null;
    }

    /**
     * Generate collision-resistant unique ID
     */
    generateId(prefix = '') {
      if (typeof crypto !== 'undefined' && crypto.randomUUID) {
        return prefix ? `${prefix}_${crypto.randomUUID()}` : crypto.randomUUID();
      }
      const timestamp = Date.now().toString(36);
      const random = Math.random().toString(36).substring(2, 10);
      return prefix ? `${prefix}_${timestamp}_${random}` : `${timestamp}_${random}`;
    }

    /**
     * Initialize connection with IndexedDB & run migrations
     */
    init() {
      if (this.initPromise) return this.initPromise;

      this.initPromise = new Promise((resolve, reject) => {
        if (!window.indexedDB) {
          return reject(new Error('IndexedDB is not supported in this browser. Cashbook requires IndexedDB to operate safely.'));
        }

        const request = indexedDB.open(DB_NAME, DB_VERSION);

        request.onupgradeneeded = (event) => {
          const db = event.target.result;
          const oldVersion = event.oldVersion;
          const newVersion = event.newVersion || DB_VERSION;
          console.info(`Database upgrade needed: from v${oldVersion} to v${newVersion}`);

          for (const migration of MIGRATIONS) {
            if (migration.version > oldVersion && migration.version <= newVersion) {
              console.info(`Applying migration v${migration.version}: ${migration.description}`);
              migration.upgrade(db, request.transaction);
            }
          }
        };

        request.onsuccess = (event) => {
          this.db = event.target.result;
          console.info(`IndexedDB "${DB_NAME}" opened successfully (v${this.db.version})`);

          this.db.onversionchange = () => {
            this.db.close();
            console.warn('Database connection closed due to version change in another tab.');
          };

          resolve(this.db);
        };

        request.onerror = (event) => {
          console.error('IndexedDB open error:', event.target.error);
          reject(event.target.error);
        };

        request.onblocked = () => {
          console.warn('IndexedDB upgrade blocked. Please close other tabs of Cashbook.');
        };
      });

      return this.initPromise;
    }

    async getDb() {
      if (!this.db) {
        await this.init();
      }
      return this.db;
    }

    /**
     * Generic promise wrapper for IndexedDB operations
     */
    async get(storeName, key) {
      const db = await this.getDb();
      return new Promise((resolve, reject) => {
        const tx = db.transaction(storeName, 'readonly');
        const store = tx.objectStore(storeName);
        const req = store.get(key);
        req.onsuccess = () => resolve(req.result || null);
        req.onerror = () => reject(req.error);
      });
    }

    async getAll(storeName) {
      const db = await this.getDb();
      return new Promise((resolve, reject) => {
        const tx = db.transaction(storeName, 'readonly');
        const store = tx.objectStore(storeName);
        const req = store.getAll();
        req.onsuccess = () => resolve(req.result || []);
        req.onerror = () => reject(req.error);
      });
    }

    async getByIndex(storeName, indexName, value) {
      const db = await this.getDb();
      return new Promise((resolve, reject) => {
        const tx = db.transaction(storeName, 'readonly');
        const store = tx.objectStore(storeName);
        const index = store.index(indexName);
        const req = index.getAll(value);
        req.onsuccess = () => resolve(req.result || []);
        req.onerror = () => reject(req.error);
      });
    }

    async add(storeName, item) {
      if (!item.id) {
        item.id = this.generateId();
      }
      const db = await this.getDb();
      return new Promise((resolve, reject) => {
        const tx = db.transaction(storeName, 'readwrite');
        const store = tx.objectStore(storeName);
        const req = store.add(item);
        req.onsuccess = () => resolve(item);
        req.onerror = () => reject(req.error);
      });
    }

    async put(storeName, item) {
      const db = await this.getDb();
      return new Promise((resolve, reject) => {
        const tx = db.transaction(storeName, 'readwrite');
        const store = tx.objectStore(storeName);
        const req = store.put(item);
        req.onsuccess = () => resolve(item);
        req.onerror = () => reject(req.error);
      });
    }

    async delete(storeName, key) {
      const db = await this.getDb();
      return new Promise((resolve, reject) => {
        const tx = db.transaction(storeName, 'readwrite');
        const store = tx.objectStore(storeName);
        const req = store.delete(key);
        req.onsuccess = () => resolve(true);
        req.onerror = () => reject(req.error);
      });
    }

    async count(storeName) {
      const db = await this.getDb();
      return new Promise((resolve, reject) => {
        const tx = db.transaction(storeName, 'readonly');
        const store = tx.objectStore(storeName);
        const req = store.count();
        req.onsuccess = () => resolve(req.result);
        req.onerror = () => reject(req.error);
      });
    }

    async clearStore(storeName) {
      const db = await this.getDb();
      return new Promise((resolve, reject) => {
        const tx = db.transaction(storeName, 'readwrite');
        const store = tx.objectStore(storeName);
        const req = store.clear();
        req.onsuccess = () => resolve(true);
        req.onerror = () => reject(req.error);
      });
    }

    /**
     * Batch insert items safely in a single transaction
     */
    async batchAdd(storeName, items) {
      const db = await this.getDb();
      return new Promise((resolve, reject) => {
        const tx = db.transaction(storeName, 'readwrite');
        const store = tx.objectStore(storeName);
        let inserted = 0;

        tx.oncomplete = () => resolve(inserted);
        tx.onerror = () => reject(tx.error);
        tx.onabort = () => reject(new Error('Batch add aborted'));

        for (const item of items) {
          if (!item.id) item.id = this.generateId();
          store.add(item);
          inserted++;
        }
      });
    }

    /**
     * Batch put/replace items
     */
    async batchPut(storeName, items) {
      const db = await this.getDb();
      return new Promise((resolve, reject) => {
        const tx = db.transaction(storeName, 'readwrite');
        const store = tx.objectStore(storeName);
        let updated = 0;

        tx.oncomplete = () => resolve(updated);
        tx.onerror = () => reject(tx.error);
        tx.onabort = () => reject(new Error('Batch put aborted'));

        for (const item of items) {
          store.put(item);
          updated++;
        }
      });
    }

    /**
     * Export all data across all 9 object stores
     */
    async exportAllData() {
      const storeNames = [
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

      const dump = {};
      for (const name of storeNames) {
        dump[name] = await this.getAll(name);
      }

      return {
        metadata: {
          app: 'Cashbook',
          version: DB_VERSION,
          exportedAt: new Date().toISOString(),
          recordCounts: Object.fromEntries(
            Object.entries(dump).map(([k, v]) => [k, v.length])
          )
        },
        stores: dump
      };
    }

    /**
     * Safe restore: clears and replaces all stores inside a single combined multi-store transaction
     */
    async restoreAllData(dump) {
      if (!dump || !dump.stores) {
        throw new Error('Invalid backup structure: missing stores payload.');
      }

      const storeNames = [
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

      const db = await this.getDb();

      return new Promise((resolve, reject) => {
        const tx = db.transaction(storeNames, 'readwrite');

        tx.oncomplete = () => {
          console.info('Full database restore completed successfully.');
          resolve(true);
        };

        tx.onerror = () => {
          console.error('Database restore error:', tx.error);
          reject(tx.error);
        };

        tx.onabort = () => {
          reject(new Error('Database restore transaction was aborted.'));
        };

        // Clear each store and repopulate
        for (const storeName of storeNames) {
          const store = tx.objectStore(storeName);
          store.clear();
          const items = dump.stores[storeName] || [];
          for (const item of items) {
            store.add(item);
          }
        }
      });
    }
  }

  window.CashbookDB = new DatabaseManager();
})(window);
