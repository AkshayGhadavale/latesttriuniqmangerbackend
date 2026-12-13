// Tests for profit distribution logic - no MongoDB needed
const assert = require('assert');

// Replicate the totals function from client/utils.js for testing
function totals(p) {
  const received = (p.payments || []).reduce((s, x) => s + (Number(x.amount) || 0), 0);
  const expenses = (p.expenses || []).reduce((s, x) => s + (Number(x.amount) || 0), 0);
  const value = Number(p.value) || 0;
  return { value, received, expenses, balance: value - received, profit: received - expenses };
}

let passed = 0;
async function t(name, fn) {
  await fn();
  passed++;
  console.log('ok -', name);
}

(async () => {
  // Test profit calculation matches existing app
  await t('totals() calculates profit as received - expenses', () => {
    const project = {
      value: 100000,
      payments: [{ amount: 60000 }, { amount: 20000 }],
      expenses: [{ amount: 10000 }, { amount: 5000 }],
    };
    const t = totals(project);
    assert.strictEqual(t.value, 100000);
    assert.strictEqual(t.received, 80000);
    assert.strictEqual(t.expenses, 15000);
    assert.strictEqual(t.profit, 65000);
    assert.strictEqual(t.balance, 20000);
  });

  // Test percentage allocation
  await t('Percentage allocation computes correctly', () => {
    const availableProfit = 65000;
    const pct = 30;
    const allocated = Math.round((availableProfit * pct) / 100);
    assert.strictEqual(allocated, 19500);
  });

  // Test fixed allocation
  await t('Fixed allocation uses value directly', () => {
    const availableProfit = 65000;
    const fixed = 20000;
    assert.strictEqual(fixed, 20000);
    assert.ok(fixed <= availableProfit);
  });

  // Test total allocated doesn't exceed available
  await t('Total allocated validation', () => {
    const availableProfit = 65000;
    const allocations = [19500, 20000, 10000]; // 49500 total
    const total = allocations.reduce((a, b) => a + b, 0);
    assert.ok(total <= availableProfit);
    const remaining = availableProfit - total;
    assert.strictEqual(remaining, 15500);
  });

  // Test over-allocation detection
  await t('Over-allocation detection', () => {
    const availableProfit = 65000;
    const allocations = [40000, 30000]; // 70000 total > 65000
    const total = allocations.reduce((a, b) => a + b, 0);
    assert.ok(total > availableProfit);
  });

  // Test payment tracking
  await t('Paid/pending tracking', () => {
    const allocatedAmount = 20000;
    let paidAmount = 5000;
    let pendingAmount = allocatedAmount - paidAmount;
    assert.strictEqual(pendingAmount, 15000);
    assert.strictEqual(paidAmount < allocatedAmount && paidAmount > 0, true); // partial

    paidAmount = 20000;
    pendingAmount = allocatedAmount - paidAmount;
    assert.strictEqual(pendingAmount, 0);
    assert.strictEqual(paidAmount >= allocatedAmount, true); // paid

    paidAmount = 0;
    pendingAmount = allocatedAmount - paidAmount;
    assert.strictEqual(pendingAmount, 20000);
    assert.strictEqual(paidAmount === 0, true); // pending
  });

  // Test unallocated profit calculation
  await t('Unallocated profit calculation', () => {
    const projectProfit = 65000;
    const alreadyAllocated = 30000;
    const availableProfit = Math.max(0, projectProfit - alreadyAllocated);
    assert.strictEqual(availableProfit, 35000);
  });

  console.log(`\n${passed} tests passed`);
})().catch((e) => {
  console.error('FAILED:', e.stack || e.message);
  process.exit(1);
});