import { cashLedger, unroundedFoldSum } from './cash-combinations.mjs';

// These are synthetic inputs, not recommended stakes or operator payout terms.
// Every stake is PER PAID LINE, in integer minor currency units.
const prices = ['1.25', '1.5', '2', '2.4'];
const selections = statusD => prices.map((odds, index) => ({ odds, status: index === 3 ? statusD : 'won' }));
const groups = stakeMinor => [{ fold: 2, stakeMinor }, { fold: 3, stakeMinor }];
const totals = ({ status, lineCount, totalCostMinor, settledReturnMinor, returnMinor, netMinor, conditionalReturnMinor, conditionalNetMinor }) => ({ status, lineCount, totalCostMinor, settledReturnMinor, returnMinor, netMinor, conditionalReturnMinor, conditionalNetMinor });

for (const state of ['won', 'pending', 'lost']) {
  const ledger = cashLedger(groups(1n), selections(state));
  console.log(JSON.stringify({ example: `D ${state}; synthetic 1 minor unit per line`, totals: totals(ledger), ...(state === 'won' ? { lines: ledger.rows } : {}) }, null, 2));
}
console.log(JSON.stringify({ example: '10000 minor units PER LINE; D pending', totals: totals(cashLedger(groups(10_000n), selections('pending'))) }, null, 2));

// Raw, dimensionless fixed-fold product sums; no line rounding or statuses.
console.log(JSON.stringify({ unroundedFold2: unroundedFoldSum(prices, 2), unroundedFold3: unroundedFoldSum(prices, 3), warning: 'The exact raw total is 40.225. It is not the rounded per-line return of 42 minor units.' }, null, 2));

const mathPrices = ['1.4', '1.45', '1.55'];
console.log(JSON.stringify({ example: 'All nonempty subsets, 100 minor units per line', totals: totals(cashLedger([1, 2, 3].map(fold => ({ fold, stakeMinor: 100n })), mathPrices.map(odds => ({ odds, status: 'won' })))), rawFoldSums: [1, 2, 3].map(fold => ({ fold, ...unroundedFoldSum(mathPrices, fold) })), warning: 'Rounded lines return 1400 minor units. The raw aggregate is 1399.4; rounding it once would return 1399.' }, null, 2));
