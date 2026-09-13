/**
 * test/test-validation.js - CSV, Deduplication & Database Verification Test Suite
 */

const fs = require('fs');
const path = require('path');

let passed = 0;
let failed = 0;

function assert(condition, message) {
  if (!condition) {
    console.error(`❌ FAIL: ${message}`);
    failed++;
    throw new Error(message);
  } else {
    console.log(`✅ PASS: ${message}`);
    passed++;
  }
}

function assertEqual(actual, expected, message) {
  if (actual !== expected) {
    console.error(`❌ FAIL: ${message} (Expected: ${expected}, Got: ${actual})`);
    failed++;
    throw new Error(`${message} -> Expected ${expected}, got ${actual}`);
  } else {
    console.log(`✅ PASS: ${message} (${actual} === ${expected})`);
    passed++;
  }
}

console.log('\n========================================');
console.log('RUNNING CSV & INTEGRITY VERIFICATION');
console.log('========================================\n');

// Load CSV module
const mockWindow = {
  CashbookConfig: {
    getTodayISO: () => '2026-09-14'
  },
  CashbookDB: {
    generateId: (prefix) => `${prefix}_test_id`,
    getAll: async (store) => {
      if (store === 'transactions') {
        return [{ id: 'tx_existing_1', date: '2026-09-01', type: 'income', amount: 5000, accountId: 'acc_1' }];
      }
      if (store === 'accounts') {
        return [{ id: 'acc_1', name: 'SBI', type: 'bank' }, { id: 'acc_2', name: 'Cash', type: 'cash' }];
      }
      if (store === 'categories') {
        return [{ id: 'cat_1', name: 'Food', type: 'expense' }];
      }
      if (store === 'debts') return [];
      return [];
    }
  }
};

const csvCode = fs.readFileSync(path.join(__dirname, '../js/csv.js'), 'utf8');
const runCSV = new Function('window', csvCode);
runCSV(mockWindow);
const CSVManager = mockWindow.CashbookCSV;

(async () => {
  try {
    console.log('--- Test CSV Parsing & Duplicate Skipping ---');
    const rawCSV = [
      'id,date,type,amount,accountId,fromAccountId,toAccountId,categoryId,debtId,savingPlanId,savingsGoalId,remark',
      'tx_existing_1,2026-09-01,income,5000,acc_1,,,,,,,Existing Duplicate',
      'tx_new_2,2026-09-05,expense,450,acc_1,,,cat_1,,,,Dinner',
      'tx_invalid_3,invalid-date,expense,-100,acc_1,,,cat_1,,,,Invalid amount and date',
      'tx_invalid_ref,2026-09-06,expense,200,acc_non_existent,,,cat_1,,,,Invalid account reference'
    ].join('\r\n');

    const validation = await CSVManager.validateImport(rawCSV);

    assertEqual(validation.totalRows, 4, 'Total data rows parsed = 4');
    assertEqual(validation.duplicateRows.length, 1, '1 duplicate row detected and scheduled to SKIP');
    assertEqual(validation.duplicateRows[0].id, 'tx_existing_1', 'Duplicate row has correct ID');

    assertEqual(validation.validRows.length, 1, '1 valid new row ready to import');
    assertEqual(validation.validRows[0].id, 'tx_new_2', 'Valid row has ID tx_new_2');
    assertEqual(validation.validRows[0].amount, 450, 'Valid row amount is 450');

    assertEqual(validation.invalidRows.length, 2, '2 invalid rows caught by validator');
    assert(validation.invalidRows[0].reason.includes('date') || validation.invalidRows[0].reason.includes('Amount'), 'Invalid row caught format error');
    assert(validation.invalidRows[1].reason.includes('Referenced account'), 'Invalid row caught broken reference error');

    console.log('\n========================================');
    console.log(`ALL VALIDATION TESTS PASSED! (${passed} checks passed, 0 failures)`);
    console.log('========================================\n');
  } catch (err) {
    console.error('Validation test failed:', err);
    process.exit(1);
  }
})();
