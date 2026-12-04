import test from 'node:test';
import assert from 'node:assert/strict';
import { cashLedger, unorderedCombinations, unroundedFoldSum } from './cash-combinations.mjs';

const prices = ['1.25', '1.5', '2', '2.4'];
const selections = statusD => prices.map((odds, index) => ({ odds, status: index === 3 ? statusD : 'won' }));
const groups = stakeMinor => [{ fold: 2, stakeMinor }, { fold: 3, stakeMinor }];

test('unordered pairs/triples are unique paid lines and round independently', () => {
  const result = cashLedger(groups(1n), selections('won'));
  assert.deepEqual(result.rows.map(line => line.indices), [[0, 1], [0, 2], [0, 3], [1, 2], [1, 3], [2, 3], [0, 1, 2], [0, 1, 3], [0, 2, 3], [1, 2, 3]]);
  assert.deepEqual(result.rows.map(line => line.returnMinor), ['2', '3', '3', '3', '4', '5', '4', '5', '6', '7']);
  assert.deepEqual(result.groups.map(group => group.returnMinor), ['20', '22']);
  assert.equal(result.lineCount, 10); assert.equal(result.totalCostMinor, '10');
  assert.equal(result.returnMinor, '42'); assert.equal(result.netMinor, '32');
  assert.equal(result.conditionalReturnMinor, null); assert.equal(result.status, 'settled');
  assert.doesNotThrow(() => JSON.stringify(result));
});

test('pending is not a zero or settled profit, and a Lost member takes precedence', () => {
  const pending = cashLedger(groups(1n), selections('pending'));
  assert.equal(pending.settledReturnMinor, '12'); assert.equal(pending.returnMinor, null); assert.equal(pending.netMinor, null);
  assert.equal(pending.conditionalReturnMinor, '42'); assert.equal(pending.conditionalNetMinor, '32');
  assert.deepEqual(pending.counts, { won: 4, lost: 0, pending: 6 });
  const lost = cashLedger(groups(1n), selections('lost'));
  assert.equal(lost.returnMinor, '12'); assert.equal(lost.netMinor, '2'); assert.equal(lost.conditionalReturnMinor, null);
  const mixed = selections('pending'); mixed[0].status = 'lost';
  const result = cashLedger(groups(1n), mixed);
  assert.deepEqual(result.counts, { won: 1, lost: 6, pending: 3 });
  assert.equal(result.settledReturnMinor, '3'); assert.equal(result.conditionalReturnMinor, '19');
  assert.ok(result.rows.filter(line => line.indices.includes(0)).every(line => line.status === 'lost' && line.returnMinor === '0'));
});

test('larger integer stakes use exact prices without rounding intermediate odds', () => {
  const won = cashLedger(groups(10_000n), selections('won'));
  assert.equal(won.totalCostMinor, '100000'); assert.equal(won.returnMinor, '402250'); assert.equal(won.netMinor, '302250');
  const pending = cashLedger(groups(10_000n), selections('pending'));
  assert.equal(pending.settledReturnMinor, '111250'); assert.equal(pending.conditionalReturnMinor, '402250'); assert.equal(pending.returnMinor, null);
  assert.equal(cashLedger([{ fold: 1, stakeMinor: 100n }], [{ odds: '1.005', status: 'won' }]).returnMinor, '101');
});

test('all nonempty subsets retain the raw-sum versus per-line-rounding distinction', () => {
  const odds = ['1.4', '1.45', '1.55'];
  const result = cashLedger([1, 2, 3].map(fold => ({ fold, stakeMinor: 100n })), odds.map(price => ({ odds: price, status: 'won' })));
  assert.equal(result.lineCount, 7); assert.equal(result.totalCostMinor, '700'); assert.equal(result.returnMinor, '1400');
  assert.deepEqual([1, 2, 3].map(fold => unroundedFoldSum(odds, fold)), [{ numerator: '22', denominator: '5' }, { numerator: '2579', denominator: '400' }, { numerator: '6293', denominator: '2000' }]);
  // (8800 + 12895 + 6293) / 2000 * 100 = 1399.4 minor units.
  assert.equal((8800n + 12895n + 6293n) * 100n, 2_798_800n);
  assert.notEqual(result.returnMinor, '1399');
});

test('separate stakes, singles, full folds and arbitrarily large money stay exact', () => {
  const result = cashLedger([{ fold: 1, stakeMinor: 7n }, { fold: 2, stakeMinor: 3n }], ['1.25', '1.5', '2'].map(odds => ({ odds, status: 'won' })));
  assert.equal(result.totalCostMinor, '30'); assert.equal(result.returnMinor, '57'); assert.equal(result.netMinor, '27');
  const large = 10n ** 40n + 1n, entries = Array.from({ length: 20 }, () => Object.freeze({ odds: '1', status: 'won' }));
  const paid = [Object.freeze({ fold: 1, stakeMinor: large }), Object.freeze({ fold: 20, stakeMinor: large })];
  const exact = cashLedger(Object.freeze(paid), Object.freeze(entries));
  assert.equal(exact.lineCount, 21); assert.equal(exact.totalCostMinor, (21n * large).toString());
  assert.equal(exact.returnMinor, exact.totalCostMinor); assert.equal(exact.netMinor, '0');
  assert.equal(typeof exact.groups[0].stakeMinor, 'string');
});

test('complete ledger size is guarded before enumeration, including equality at the budget', () => {
  const entries = Array.from({ length: 5 }, () => ({ odds: '2', status: 'won' }));
  assert.equal(cashLedger([{ fold: 2, stakeMinor: 1n }], entries, { maxLines: 10 }).lineCount, 10);
  assert.throws(() => cashLedger([{ fold: 2, stakeMinor: 1n }, { fold: 5, stakeMinor: 1n }], entries, { maxLines: 10 }), /requested ledger has 11 lines; limit is 10/);
  assert.throws(() => cashLedger([{ fold: 10, stakeMinor: 1n }], Array.from({ length: 20 }, () => ({ odds: '1', status: 'won' }))), /184756 lines; limit is 10000/);
  assert.throws(() => cashLedger([{ fold: 2, stakeMinor: 1n }], entries, { maxLines: 10_001 }), RangeError);
  assert.equal(cashLedger([{ fold: 2, stakeMinor: 1n }], entries, {}).lineCount, 10);
  assert.equal(cashLedger([{ fold: 2, stakeMinor: 1n }], entries, { maxLines: undefined }).lineCount, 10);
});

test('strict strings and unsupported settlement fields fail without mutation or coercion', () => {
  const paid = [{ fold: 1, stakeMinor: 1n }], entry = odds => [{ odds, status: 'won' }];
  for (const odds of [1.5, '', ' 1.5', '1.5 ', '+1.5', '.5', '1.', '01.5', '1e3', '1.00000', 'NaN']) assert.throws(() => cashLedger(paid, entry(odds)), TypeError);
  for (const odds of ['0', '0.9999', '1000000.0001', '1000000000000000000000']) assert.throws(() => cashLedger(paid, entry(odds)), RangeError);
  for (const odds of ['1', '1.0000', '1000000', '1000000.0000']) assert.equal(cashLedger(paid, entry(odds)).status, 'settled');
  assert.throws(() => cashLedger(paid, [{ odds: '2', status: 'void' }]), TypeError);
  assert.throws(() => cashLedger(paid, [{ odds: '2', status: 'won', banker: true }]), TypeError);
  assert.throws(() => cashLedger([{ fold: 1, stakeMinor: 1n, bonus: true }], entry('2')), TypeError);
  assert.throws(() => cashLedger([{ fold: 1, stakeMinor: 1 }], entry('2')), TypeError);
  assert.throws(() => cashLedger([{ fold: 1, stakeMinor: 0n }], entry('2')), RangeError);
  assert.throws(() => cashLedger([{ fold: 0, stakeMinor: 1n }], entry('2')), RangeError);
  const duplicate = [{ fold: 1, stakeMinor: 1n }, { fold: 1, stakeMinor: 2n }];
  assert.throws(() => cashLedger(duplicate, [...entry('2'), ...entry('3')]), /distinct/);
});

test('holes, accessors and malformed object shapes fail before a ledger can be built', () => {
  const paid = [{ fold: 1, stakeMinor: 1n }], valid = [{ odds: '2', status: 'won' }];
  assert.throws(() => cashLedger(Array(1), valid), TypeError); assert.throws(() => cashLedger(paid, Array(1)), TypeError);
  assert.throws(() => cashLedger([], valid), RangeError); assert.throws(() => cashLedger(paid, []), RangeError);
  let getterCalls = 0;
  const dangerous = { get odds() { getterCalls++; return '2'; }, status: 'won' };
  assert.throws(() => cashLedger(paid, [dangerous]), TypeError); assert.equal(getterCalls, 0);
  assert.throws(() => cashLedger(paid, [Object.create({ odds: '2', status: 'won' })]), TypeError);
  assert.throws(() => cashLedger(paid, valid, null), TypeError); assert.throws(() => cashLedger(paid, valid, { maxLines: 0 }), RangeError);
  assert.throws(() => cashLedger(paid, valid, { maxLines: 1.5 }), TypeError); assert.throws(() => cashLedger(paid, valid, { unsafe: true }), TypeError);
  const original = structuredClone([paid, valid]); cashLedger(paid, valid); assert.deepEqual([paid, valid], original);
});

test('coefficient DP agrees with independent small bit-mask products and has no ledger-size shortcut claim', () => {
  const odds = ['1.0001', '2.3456', '3.9999', '1000000'], scaled = [10001n, 23456n, 39999n, 10000000000n];
  for (let fold = 0; fold <= 4; fold++) {
    let expected = 0n;
    for (let mask = 0; mask < 16; mask++) {
      const indices = [0, 1, 2, 3].filter(index => mask & (1 << index));
      if (indices.length === fold) expected += indices.reduce((product, index) => product * scaled[index], 1n);
    }
    const sum = unroundedFoldSum(odds, fold);
    assert.equal(BigInt(sum.numerator) * 10_000n ** BigInt(fold), expected * BigInt(sum.denominator));
  }
  assert.deepEqual(unroundedFoldSum(Array(20).fill('1'), 10), { numerator: '184756', denominator: '1' });
  assert.deepEqual(unroundedFoldSum(['1.25'], 0), { numerator: '1', denominator: '1' });
  assert.deepEqual([...unorderedCombinations(0, 0)], [[]]);
  assert.throws(() => unroundedFoldSum(Array(1), 1), TypeError);
  assert.throws(() => unroundedFoldSum(['1'], 2), RangeError);
});
