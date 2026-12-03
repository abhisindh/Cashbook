/**
 * js/config.js - Centralized Application Configuration & Preferences
 * 
 * Manages lightweight application-wide settings stored in localStorage.
 * Changing application name, icon, currency, or formats updates the entire app dynamically.
 */

(function(window) {
  'use strict';

  const STORAGE_KEY = 'cashbook_config';

  const DEFAULTS = {
    appName: 'Cashbook',
    appTagline: 'Personal Finance, Private & Offline',
    appIcon: 'account_balance_wallet', // material icon name or SVG reference
    currency: {
      code: 'INR',
      symbol: '₹',
      placement: 'before' // 'before' | 'after'
    },
    dateFormat: 'YYYY-MM-DD', // 'YYYY-MM-DD' | 'DD/MM/YYYY' | 'MM/DD/YYYY'
    storageWarningThreshold: 80, // percentage
    storageCriticalThreshold: 90, // percentage
    backupReminderDays: 30,
    lastBackupDate: null,
    dismissedNotificationKeys: {},
    theme: 'system', // 'system' | 'light' | 'dark'
    accountOrder: [],
    categoryOrder: []
  };

  class ConfigManager {
    constructor() {
      this.config = this._load();
      this.listeners = new Set();
    }

    _load() {
      try {
        const stored = localStorage.getItem(STORAGE_KEY);
        if (stored) {
          const parsed = JSON.parse(stored);
          return Object.assign({}, DEFAULTS, parsed);
        }
      } catch (e) {
        console.warn('Failed to load config from localStorage, using defaults', e);
      }
      return Object.assign({}, DEFAULTS);
    }

    _save() {
      try {
        localStorage.setItem(STORAGE_KEY, JSON.stringify(this.config));
        this._notify();
      } catch (e) {
        console.error('Failed to save config to localStorage', e);
      }
    }

    get(key) {
      if (key in this.config) {
        return this.config[key];
      }
      return DEFAULTS[key];
    }

    set(key, value) {
      this.config[key] = value;
      this._save();
    }

    update(partial) {
      Object.assign(this.config, partial);
      this._save();
    }

    reset() {
      this.config = Object.assign({}, DEFAULTS);
      this._save();
    }

    subscribe(listener) {
      this.listeners.add(listener);
      return () => this.listeners.delete(listener);
    }

    _notify() {
      for (const listener of this.listeners) {
        try {
          listener(this.config);
        } catch (err) {
          console.error('Config listener error', err);
        }
      }
      // Also update DOM elements that reflect appName and icon
      this.applyToDOM();
    }

    applyToDOM() {
      const nameElements = document.querySelectorAll('[data-bind="appName"]');
      nameElements.forEach(el => {
        el.textContent = this.get('appName');
      });

      const iconElements = document.querySelectorAll('[data-bind="appIcon"]');
      iconElements.forEach(el => {
        el.textContent = this.get('appIcon');
      });

      const titleEl = document.querySelector('title');
      if (titleEl) {
        titleEl.textContent = this.get('appName') + ' — ' + this.get('appTagline');
      }

      // Theme
      const theme = this.get('theme');
      if (theme === 'dark' || (theme === 'system' && window.matchMedia('(prefers-color-scheme: dark)').matches)) {
        document.documentElement.setAttribute('data-theme', 'dark');
      } else {
        document.documentElement.setAttribute('data-theme', 'light');
      }
    }

    formatCurrency(amount) {
      const num = Number(amount) || 0;
      const currency = this.get('currency') || DEFAULTS.currency;
      const formattedNumber = Math.abs(num).toLocaleString(undefined, {
        minimumFractionDigits: 2,
        maximumFractionDigits: 2
      });

      const isNegative = num < 0;
      const sign = isNegative ? '-' : '';

      if (currency.placement === 'after') {
        return `${sign}${formattedNumber} ${currency.symbol}`;
      }
      return `${sign}${currency.symbol}${formattedNumber}`;
    }

    formatDate(dateStr) {
      if (!dateStr) return '';
      // Ensure dateStr is parsed cleanly without timezone offset shift
      const parts = dateStr.split('-');
      if (parts.length !== 3) return dateStr;
      const [year, month, day] = parts;
      const fmt = this.get('dateFormat') || DEFAULTS.dateFormat;
      if (fmt === 'DD/MM/YYYY') {
        return `${day}/${month}/${year}`;
      } else if (fmt === 'MM/DD/YYYY') {
        return `${month}/${day}/${year}`;
      }
      return `${year}-${month}-${day}`;
    }

    parseDateInput(dateStr) {
      // Returns YYYY-MM-DD
      if (!dateStr) return '';
      return dateStr.trim();
    }

    getTodayISO() {
      const now = new Date();
      const year = now.getFullYear();
      const month = String(now.getMonth() + 1).padStart(2, '0');
      const day = String(now.getDate()).padStart(2, '0');
      return `${year}-${month}-${day}`;
    }
  }

  window.CashbookConfig = new ConfigManager();
})(window);
