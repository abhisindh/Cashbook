/**
 * js/csv.js - CSV Transaction Import & Export Engine
 * 
 * Provides robust CSV generation, parsing, validation, duplicate detection (SKIP),
 * preview modal generation, and safe batch insertion.
 */

(function(window) {
  'use strict';

  const CSV_HEADERS = [
    'id',
    'date',
    'type',
    'amount',
    'accountId',
    'fromAccountId',
    'toAccountId',
    'categoryId',
    'debtId',
    'savingPlanId',
    'savingsGoalId',
    'retrospectiveGroupId',
    'balanceDelta',
    'remark'
  ];

  class CSVManager {
    constructor() {
      this.db = window.CashbookDB;
    }

    /**
     * Export all transactions to CSV string and initiate download
     */
    async exportTransactionsToCSV() {
      const txs = await this.db.getAll('transactions');
      const rows = [CSV_HEADERS.join(',')];

      for (const tx of txs) {
        const row = CSV_HEADERS.map(header => {
          let val = tx[header];
          if (val === undefined || val === null) val = '';
          val = String(val);
          // Escape quotes and commas
          if (val.includes(',') || val.includes('"') || val.includes('\n')) {
            val = `"${val.replace(/"/g, '""')}"`;
          }
          return val;
        });
        rows.push(row.join(','));
      }

      const csvContent = rows.join('\r\n');
      const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      const dateStr = window.CashbookConfig.getTodayISO();
      link.setAttribute('href', url);
      link.setAttribute('download', `cashbook_transactions_${dateStr}.csv`);
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
      URL.revokeObjectURL(url);
    }

    /**
     * Parse raw CSV text safely handling quoted values and newlines
     */
    parseCSV(text) {
      const lines = [];
      let row = [];
      let inQuotes = false;
      let currentValue = '';

      for (let i = 0; i < text.length; i++) {
        const char = text[i];
        const nextChar = text[i + 1];

        if (char === '"') {
          if (inQuotes && nextChar === '"') {
            currentValue += '"';
            i++; // skip escaped quote
          } else {
            inQuotes = !inQuotes;
          }
        } else if (char === ',' && !inQuotes) {
          row.push(currentValue.trim());
          currentValue = '';
        } else if ((char === '\r' || char === '\n') && !inQuotes) {
          if (char === '\r' && nextChar === '\n') i++;
          row.push(currentValue.trim());
          currentValue = '';
          if (row.length > 0 && row.some(cell => cell !== '')) {
            lines.push(row);
          }
          row = [];
        } else {
          currentValue += char;
        }
      }

      if (currentValue.length > 0 || row.length > 0) {
        row.push(currentValue.trim());
        if (row.some(cell => cell !== '')) {
          lines.push(row);
        }
      }

      return lines;
    }

    /**
     * Validate parsed CSV rows against database schema and reference integrity
     */
    async validateImport(csvText) {
      const parsed = this.parseCSV(csvText);
      if (parsed.length === 0) {
        throw new Error('CSV file is empty.');
      }

      const headerRow = parsed[0].map(h => h.toLowerCase());
      const headerIndexMap = {};
      CSV_HEADERS.forEach(h => {
        headerIndexMap[h] = headerRow.indexOf(h.toLowerCase());
      });

      // Ensure minimal essential columns exist
      if (headerIndexMap.date === -1 || headerIndexMap.type === -1 || headerIndexMap.amount === -1) {
        throw new Error('CSV is missing mandatory header columns: date, type, amount.');
      }

      const existingTxs = await this.db.getAll('transactions');
      const existingTxIds = new Set(existingTxs.map(t => t.id));

      const accounts = await this.db.getAll('accounts');
      const accountIds = new Set(accounts.map(a => a.id));

      const categories = await this.db.getAll('categories');
      const categoryIds = new Set(categories.map(c => c.id));

      const debts = await this.db.getAll('debts');
      const debtIds = new Set(debts.map(d => d.id));

      const validRows = [];
      const duplicateRows = [];
      const invalidRows = [];

      const validTypes = ['income', 'expense', 'transfer', 'adjustment', 'debt_lend', 'debt_borrow', 'debt_repayment', 'retrospective_offset'];

      for (let i = 1; i < parsed.length; i++) {
        const rowData = parsed[i];
        const rowNum = i + 1;
        const rowObj = {};

        CSV_HEADERS.forEach(h => {
          const idx = headerIndexMap[h];
          rowObj[h] = (idx !== -1 && idx < rowData.length) ? rowData[idx] : null;
        });

        const id = rowObj.id ? rowObj.id.trim() : this.db.generateId('tx');
        rowObj.id = id;

        // Check duplicates first
        if (existingTxIds.has(id)) {
          duplicateRows.push({ rowNum, id, rowObj, reason: 'Transaction ID already exists in database (will be skipped).' });
          continue;
        }

        const errors = [];

        // Validate date
        if (!rowObj.date || !/^\d{4}-\d{2}-\d{2}$/.test(rowObj.date)) {
          errors.push('Invalid date format (must be YYYY-MM-DD).');
        }

        // Validate type
        if (!rowObj.type || !validTypes.includes(rowObj.type)) {
          errors.push(`Invalid type: "${rowObj.type}".`);
        }

        // Validate amount
        const amount = Number(rowObj.amount);
        if (isNaN(amount) || amount <= 0) {
          errors.push('Amount must be a positive number.');
        } else {
          rowObj.amount = Math.round(amount * 100) / 100;
        }

        // Validate references
        if (['income', 'expense', 'adjustment', 'retrospective_offset'].includes(rowObj.type)) {
          if (!rowObj.accountId || !accountIds.has(rowObj.accountId)) {
            errors.push(`Referenced account "${rowObj.accountId}" does not exist.`);
          }
        }

        if (rowObj.type === 'retrospective_offset') {
          const balanceDelta = Number(rowObj.balanceDelta);
          if (!rowObj.retrospectiveGroupId) {
            errors.push('Retrospective balance offset must be linked to its retrospective entry.');
          }
          if (!Number.isFinite(balanceDelta) || balanceDelta === 0 || Math.abs(balanceDelta) !== amount) {
            errors.push('Retrospective balance offset must include a matching non-zero balanceDelta.');
          } else {
            rowObj.balanceDelta = balanceDelta;
          }
        }

        if (['income', 'expense'].includes(rowObj.type)) {
          if (rowObj.categoryId && !categoryIds.has(rowObj.categoryId)) {
            errors.push(`Referenced category "${rowObj.categoryId}" does not exist.`);
          }
        }

        if (rowObj.type === 'transfer') {
          if (!rowObj.fromAccountId || !accountIds.has(rowObj.fromAccountId)) {
            errors.push(`Source account "${rowObj.fromAccountId}" does not exist.`);
          }
          if (!rowObj.toAccountId || !accountIds.has(rowObj.toAccountId)) {
            errors.push(`Destination account "${rowObj.toAccountId}" does not exist.`);
          }
          if (rowObj.fromAccountId === rowObj.toAccountId) {
            errors.push('Source and destination accounts must differ.');
          }
        }

        if (rowObj.type === 'debt_repayment' && rowObj.debtId) {
          if (!debtIds.has(rowObj.debtId)) {
            errors.push(`Referenced debt "${rowObj.debtId}" does not exist.`);
          }
        }

        if (errors.length > 0) {
          invalidRows.push({ rowNum, id, rowObj, reason: errors.join(' ') });
        } else {
          validRows.push(rowObj);
        }
      }

      return {
        totalRows: parsed.length - 1,
        validRows,
        duplicateRows,
        invalidRows
      };
    }

    /**
     * Commit valid non-duplicate rows
     */
    async executeImport(validRows) {
      if (!validRows || validRows.length === 0) {
        return 0;
      }

      const txs = validRows.map(row => ({
        ...row,
        amount: Number(row.amount),
        createdAt: row.createdAt || new Date().toISOString()
      }));

      await this.db.batchAdd('transactions', txs);
      return txs.length;
    }
  }

  window.CashbookCSV = new CSVManager();
})(window);
