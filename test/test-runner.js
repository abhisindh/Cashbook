/**
 * test/test-runner.js - Headless Automated Accounting & Engine Test Suite
 * 
 * Verifies all financial formulas, double-entry consistency, credit card liabilities,
 * debt receivables/payables, savings progress, and zero automatic mutation rules.
 */

// Simple test harness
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

// Load calculation engine directly by mocking browser environment if run in Node
const mockWindow = {};
const fs = require('fs');
const path = require('path');

const calcCode = fs.readFileSync(path.join(__dirname, '../js/calculations.js'), 'utf8');
const runInContext = new Function('window', calcCode);
runInContext(mockWindow);
const Calculations = mockWindow.CashbookCalculations;

console.log('\n========================================');
console.log('RUNNING CASHBOOK ACCOUNTING VERIFICATION');
console.log('========================================\n');

try {
  // 1. ACCOUNTS & BALANCES TEST
  console.log('--- Test 1: Account Balances & Opening Balances ---');
  const accounts = [
    { id: 'acc_bank', name: 'SBI Bank', type: 'bank', active: true },
    { id: 'acc_cash', name: 'Cash in Hand', type: 'cash', active: true },
    { id: 'acc_card', name: 'SBI Elite', type: 'credit_card', active: true, creditLimit: 100000 }
  ];

  const transactions = [
    // Opening balances
    { id: 'tx_1', date: '2026-09-01', type: 'adjustment', amount: 50000, accountId: 'acc_bank' },
    { id: 'tx_2', date: '2026-09-01', type: 'adjustment', amount: 5000, accountId: 'acc_cash' },
    // Income
    { id: 'tx_3', date: '2026-09-05', type: 'income', amount: 30000, accountId: 'acc_bank' },
    // Expense on Cash
    { id: 'tx_4', date: '2026-09-06', type: 'expense', amount: 1500, accountId: 'acc_cash' },
    // Transfer from Bank to Cash
    { id: 'tx_5', date: '2026-09-07', type: 'transfer', amount: 10000, fromAccountId: 'acc_bank', toAccountId: 'acc_cash' }
  ];

  let balances = Calculations.calculateAccountBalances(accounts, transactions, []);
  assertEqual(balances.acc_bank.balance, 70000, 'Bank balance (50000 adj + 30000 inc - 10000 xfer)');
  assertEqual(balances.acc_cash.balance, 13500, 'Cash balance (5000 adj - 1500 exp + 10000 xfer)');
  assertEqual(balances.acc_card.outstanding, 0, 'Credit card has 0 initial outstanding');
  assertEqual(balances.acc_card.availableCredit, 100000, 'Available credit is full credit limit');

  // 2. CREDIT CARD ACCOUNTING
  console.log('\n--- Test 2: Credit Card Purchases & Bill Payments ---');
  // Credit card purchase: Expense recorded against credit card
  transactions.push({ id: 'tx_6', date: '2026-09-10', type: 'expense', amount: 15000, accountId: 'acc_card' });
  balances = Calculations.calculateAccountBalances(accounts, transactions, []);

  assertEqual(balances.acc_card.outstanding, 15000, 'Credit card outstanding is positive liability 15,000');
  assertEqual(balances.acc_card.availableCredit, 85000, 'Available credit = 100,000 - 15,000 = 85,000');

  // Paying credit card bill from bank: Transfer from Bank to Card!
  // Does NOT create another expense. Settles liability.
  transactions.push({ id: 'tx_7', date: '2026-09-12', type: 'transfer', amount: 10000, fromAccountId: 'acc_bank', toAccountId: 'acc_card' });
  balances = Calculations.calculateAccountBalances(accounts, transactions, []);

  assertEqual(balances.acc_bank.balance, 60000, 'Bank balance reduced by 10,000 bill payment');
  assertEqual(balances.acc_card.outstanding, 5000, 'Credit card outstanding reduced to 5,000');
  assertEqual(balances.acc_card.availableCredit, 95000, 'Available credit restored to 95,000');

  // Verify Cash Flow for period does not double-count card payment
  const summary = Calculations.calculatePeriodSummary(transactions);
  assertEqual(summary.income, 30000, 'Period Income is 30,000');
  assertEqual(summary.expenses, 16500, 'Period Expenses is 1500 (cash) + 15000 (card) = 16,500. Transfer does NOT count as expense!');
  assertEqual(summary.netCashFlow, 13500, 'Net Cash Flow = 30000 - 16500 = 13,500');

  // 3. DEBT SYSTEM: MONEY LENT (RECEIVABLES) & BORROWED (PAYABLES)
  console.log('\n--- Test 3: Debts (Lending & Borrowing) ---');
  const debts = [
    { id: 'debt_lent', person: 'Alice', direction: 'lent', principal: 10000, startDate: '2026-09-02', status: 'active' },
    { id: 'debt_borrowed', person: 'Bob', direction: 'borrowed', principal: 20000, startDate: '2026-09-03', status: 'active' }
  ];

  // User lends 10,000 to Alice from Bank
  transactions.push({ id: 'tx_8', date: '2026-09-02', type: 'debt_lend', amount: 10000, fromAccountId: 'acc_bank', debtId: 'debt_lent' });
  // User borrows 20,000 from Bob into Bank
  transactions.push({ id: 'tx_9', date: '2026-09-03', type: 'debt_borrow', amount: 20000, toAccountId: 'acc_bank', debtId: 'debt_borrowed' });

  balances = Calculations.calculateAccountBalances(accounts, transactions, debts);
  assertEqual(balances.acc_bank.balance, 70000, 'Bank balance: 60000 - 10000 (lent) + 20000 (borrowed) = 70,000');

  // Check Debt outstanding calculations
  let calculatedDebts = Calculations.calculateDebts(debts, transactions);
  const aliceDebt = calculatedDebts.find(d => d.id === 'debt_lent');
  const bobDebt = calculatedDebts.find(d => d.id === 'debt_borrowed');

  assertEqual(aliceDebt.outstanding, 10000, 'Alice outstanding receivable is 10,000');
  assertEqual(bobDebt.outstanding, 20000, 'Bob outstanding payable is 20,000');

  // Alice repays 4,000 into Bank
  transactions.push({ id: 'tx_10', date: '2026-09-14', type: 'debt_repayment', amount: 4000, toAccountId: 'acc_bank', debtId: 'debt_lent' });
  // User repays 5,000 to Bob from Bank
  transactions.push({ id: 'tx_11', date: '2026-09-14', type: 'debt_repayment', amount: 5000, fromAccountId: 'acc_bank', debtId: 'debt_borrowed' });

  balances = Calculations.calculateAccountBalances(accounts, transactions, debts);
  calculatedDebts = Calculations.calculateDebts(debts, transactions);

  assertEqual(balances.acc_bank.balance, 69000, 'Bank balance: 70000 + 4000 (repayment recvd) - 5000 (repayment paid) = 69,000');
  assertEqual(calculatedDebts.find(d => d.id === 'debt_lent').outstanding, 6000, 'Alice debt reduced to 6,000');
  assertEqual(calculatedDebts.find(d => d.id === 'debt_borrowed').outstanding, 15000, 'Bob debt reduced to 15,000');

  // Verify that lending, borrowing, and debt repayments DID NOT corrupt income or expenses!
  const summaryAfterDebts = Calculations.calculatePeriodSummary(transactions);
  assertEqual(summaryAfterDebts.income, 30000, 'Income remains 30,000 (borrowing and repayments received are NOT income)');
  assertEqual(summaryAfterDebts.expenses, 16500, 'Expenses remain 16,500 (lending and repayments paid are NOT expenses)');

  // 4. NET WORTH CALCULATION
  console.log('\n--- Test 4: Net Worth ---');
  // Assets = Bank (69,000) + Cash (13,500) + Receivable from Alice (6,000) = 88,500
  // Liabilities = Credit card outstanding (5,000) + Payable to Bob (15,000) = 20,000
  // Net Worth = 88,500 - 20,000 = 68,500
  const netWorth = Calculations.calculateNetWorth(balances, calculatedDebts);
  assertEqual(netWorth.totalAssets, 88500, 'Total Assets = 69000 + 13500 + 6000 = 88,500');
  assertEqual(netWorth.totalLiabilities, 20000, 'Total Liabilities = 5000 (Card) + 15000 (Bob) = 20,000');
  assertEqual(netWorth.netWorth, 68500, 'Net Worth = 88,500 - 20,000 = 68,500');

  // 5. SAVING PLANS & SAVINGS GOALS
  console.log('\n--- Test 5: Saving Plans & Goals ---');
  const savingPlans = [
    { id: 'sp_inst', name: 'Institute Fee', monthlyTarget: 3500, active: true }
  ];
  const savingsGoals = [
    { id: 'goal_laptop', name: 'New Laptop', targetAmount: 80000, active: true, targetDate: '2027-06-30' }
  ];

  // Transfer from Bank to Cash tagged with saving plan
  transactions.push({ id: 'tx_12', date: '2026-09-13', type: 'transfer', amount: 3500, fromAccountId: 'acc_bank', toAccountId: 'acc_cash', savingPlanId: 'sp_inst' });
  // Transfer tagged with savings goal
  transactions.push({ id: 'tx_13', date: '2026-09-13', type: 'transfer', amount: 15000, fromAccountId: 'acc_bank', toAccountId: 'acc_cash', savingsGoalId: 'goal_laptop' });

  const spProgress = Calculations.calculateSavingPlansProgress(savingPlans, transactions, '2026-09');
  assertEqual(spProgress[0].actualAllocated, 3500, 'Saving plan allocated 3,500');
  assertEqual(spProgress[0].percentage, 100, 'Saving plan is 100% completed for September');
  assertEqual(spProgress[0].isCompleted, true, 'Saving plan marked completed');

  const sgProgress = Calculations.calculateSavingsGoalsProgress(savingsGoals, transactions);
  assertEqual(sgProgress[0].saved, 15000, 'Savings goal accumulated 15,000');
  assertEqual(sgProgress[0].remaining, 65000, 'Savings goal remaining: 65,000');
  assert(sgProgress[0].percentage === 18.75, 'Savings goal progress is 18.75%');

  // 6. SPENDING LIMITS & PACE PROJECTIONS
  console.log('\n--- Test 6: Spending Limits & Pace ---');
  const spendingLimits = [
    { id: 'lim_food', categoryId: 'cat_food', amount: 12500, period: 'monthly', startDate: '2026-09-01', active: true }
  ];
  const categories = [
    { id: 'cat_food', name: 'Food & Dining', type: 'expense', active: true }
  ];

  // Add food expense
  transactions.push({ id: 'tx_14', date: '2026-09-15', type: 'expense', amount: 8100, accountId: 'acc_cash', categoryId: 'cat_food' });

  const budgetUsage = Calculations.calculateBudgetUsage(spendingLimits, transactions, categories, '2026-09');
  assertEqual(budgetUsage[0].spent, 8100, 'Spent in Food category is 8,100');
  assertEqual(budgetUsage[0].limitAmount, 12500, 'Limit is 12,500');
  assertEqual(budgetUsage[0].remaining, 4400, 'Remaining budget is 4,400');
  assert(budgetUsage[0].isAheadOfPace, 'Spending is ahead of expected pace');

  console.log('\n========================================');
  console.log(`ALL TESTS PASSED! (${passed} checks passed, 0 failures)`);
  console.log('========================================\n');
} catch (e) {
  console.error('\nTEST SUITE FAILED:', e);
  process.exit(1);
}
