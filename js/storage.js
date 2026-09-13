/**
 * js/storage.js - Browser Storage Monitoring & Capacity Growth Forecasting
 * 
 * Uses navigator.storage.estimate() and historical transaction rate to forecast
 * when 90% storage quota will be reached. Alerts at 80% and 90% thresholds.
 */

(function(window) {
  'use strict';

  class StorageManager {
    constructor() {
      this.db = window.CashbookDB;
    }

    /**
     * Get storage estimate, quota, usage percentage and persistent status
     */
    async getStorageStats() {
      let usage = 0;
      let quota = 0;
      let isPersisted = false;

      if (navigator.storage && navigator.storage.estimate) {
        try {
          const est = await navigator.storage.estimate();
          usage = est.usage || 0;
          quota = est.quota || 0;
        } catch (e) {
          console.warn('Storage estimate failed', e);
        }
      }

      if (navigator.storage && navigator.storage.persisted) {
        try {
          isPersisted = await navigator.storage.persisted();
        } catch (e) {
          console.warn('Storage persisted check failed', e);
        }
      }

      const percentage = quota > 0 ? (usage / quota) * 100 : 0;
      const txCount = await this.db.count('transactions');

      return {
        usageBytes: usage,
        quotaBytes: quota,
        percentage,
        isPersisted,
        transactionCount: txCount,
        usageMB: (usage / (1024 * 1024)).toFixed(2),
        quotaMB: (quota / (1024 * 1024)).toFixed(0)
      };
    }

    /**
     * Request persistent storage to prevent browser eviction
     */
    async requestPersistence() {
      if (navigator.storage && navigator.storage.persist) {
        return await navigator.storage.persist();
      }
      return false;
    }

    /**
     * Estimate time until 90% storage usage based on 30-90 days historical growth
     */
    async estimateCapacityRunway() {
      const stats = await this.getStorageStats();
      if (stats.quotaBytes === 0) {
        return { status: 'unknown', text: 'Storage quota unknown.' };
      }

      const allTx = await this.db.getAll('transactions');
      if (allTx.length < 10) {
        return { status: 'insufficient', text: 'Not enough historical data.' };
      }

      // Find date range of transactions
      const dates = allTx.map(t => t.date).filter(Boolean).sort();
      if (dates.length === 0) {
        return { status: 'insufficient', text: 'Not enough historical data.' };
      }

      const earliestDate = new Date(dates[0]);
      const latestDate = new Date(dates[dates.length - 1]);
      const spanDays = Math.max(1, Math.round((latestDate - earliestDate) / (1000 * 60 * 60 * 24)));

      // Require at least 30 days of data for reliable forecast
      if (spanDays < 30) {
        return { status: 'insufficient', text: 'Not enough historical data (at least 30 days history required).' };
      }

      // Filter transactions within the last 30 to 90 days
      const cutoffDate = new Date(latestDate);
      cutoffDate.setDate(cutoffDate.getDate() - 90);
      const cutoffStr = cutoffDate.toISOString().substring(0, 10);

      const recentTx = allTx.filter(t => t.date >= cutoffStr);
      const activeSpanDays = Math.min(spanDays, 90);

      // Estimate bytes per transaction based on current usage
      const avgBytesPerTx = stats.usageBytes > 0 ? (stats.usageBytes / allTx.length) : 1024;
      const txPerDay = recentTx.length / activeSpanDays;
      const bytesPerDay = txPerDay * avgBytesPerTx;

      if (bytesPerDay <= 0) {
        return { status: 'stable', text: 'Storage growth rate is minimal.' };
      }

      // Target is 90% of quota
      const criticalBytes = stats.quotaBytes * 0.90;
      const remainingBytesUntilCritical = criticalBytes - stats.usageBytes;

      if (remainingBytesUntilCritical <= 0) {
        return { status: 'critical', days: 0, text: 'Storage has already reached or exceeded 90% critical threshold!' };
      }

      const daysUntil90 = Math.round(remainingBytesUntilCritical / bytesPerDay);

      return {
        status: 'calculated',
        days: daysUntil90,
        bytesPerDay,
        txPerDay: txPerDay.toFixed(1),
        text: `Estimated ~${daysUntil90} days until 90% capacity at current growth rate.`
      };
    }

    /**
     * Check storage thresholds and create persistent alerts if necessary
     */
    async checkStorageAlerts() {
      const stats = await this.getStorageStats();
      const warnThreshold = window.CashbookConfig.get('storageWarningThreshold') || 80;
      const critThreshold = window.CashbookConfig.get('storageCriticalThreshold') || 90;

      if (stats.percentage >= critThreshold) {
        await window.CashbookNotifications.createNotification({
          type: 'ALERT',
          title: 'Critical: Storage reached 90%',
          message: `Browser storage is at ${stats.percentage.toFixed(1)}% (${stats.usageMB} MB of ${stats.quotaMB} MB). Please export a full backup.`,
          sourceType: 'storage',
          sourceId: 'storage_critical',
          priority: 'critical',
          deduplicationKey: 'storage:90-percent',
          payload: { action: 'open_storage' }
        });
      } else if (stats.percentage >= warnThreshold) {
        await window.CashbookNotifications.createNotification({
          type: 'ALERT',
          title: 'Storage warning',
          message: `Browser storage is at ${stats.percentage.toFixed(1)}% (${stats.usageMB} MB used).`,
          sourceType: 'storage',
          sourceId: 'storage_warning',
          priority: 'high',
          deduplicationKey: 'storage:warning',
          payload: { action: 'open_storage' }
        });
      }

      // Check growth runway
      const runway = await this.estimateCapacityRunway();
      if (runway.status === 'calculated' && runway.days <= 90) {
        await window.CashbookNotifications.createNotification({
          type: 'SUGGESTION',
          title: 'Proactive storage warning',
          message: `At your current transaction growth rate, your browser storage may reach 90% capacity in approximately ${runway.days} days.`,
          sourceType: 'storage',
          sourceId: 'storage_runway',
          priority: 'normal',
          deduplicationKey: 'storage:runway-90-days',
          payload: { action: 'open_storage' }
        });
      }
    }
  }

  window.CashbookStorage = new StorageManager();
})(window);
