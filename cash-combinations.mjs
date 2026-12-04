/**
 * Exact educational cash-combination arithmetic, not an operator settlement API.
 * No voids, correlated-selection validation, bankers, bonuses, taxes or cash-out.
 * Money enters as positive BigInt minor units. Prices enter as decimal strings.
 * The rounded ledger enumerates lines; the polynomial helper does not settle it.
 */
export const REFERENCE_LIMITS = Object.freeze({ maxSelections: 20, maxLines: 10_000 });
const ODDS_SCALE = 10_000n;
const MAX_SCALED_ODDS = 1_000_000n * ODDS_SCALE;
const STATES = new Set(['won', 'lost', 'pending']);

function denseArray(value, name, minLength, maxLength) {
  if (!Array.isArray(value)) throw new TypeError(`${name} must be an array`);
  if (value.length < minLength || value.length > maxLength) throw new RangeError(`${name} length must be ${minLength}..${maxLength}`);
  const copy = [];
  for (let index = 0; index < value.length; index++) {
    const descriptor = Object.getOwnPropertyDescriptor(value, String(index));
    if (!descriptor || !Object.hasOwn(descriptor, 'value')) throw new TypeError(`${name} must be dense and contain data values`);
    copy.push(descriptor.value);
  }
  return copy;
}

function dataRecord(value, name, allowed, required = allowed) {
  if (value === null || typeof value !== 'object' || Array.isArray(value) || ![Object.prototype, null].includes(Object.getPrototypeOf(value))) throw new TypeError(`${name} must be a plain data object`);
  const descriptors = Object.getOwnPropertyDescriptors(value), keys = Reflect.ownKeys(descriptors);
  if (keys.some(key => typeof key !== 'string' || !allowed.includes(key)) || required.some(key => !Object.hasOwn(descriptors, key))) throw new TypeError(`${name} has missing or unsupported fields`);
  const copy = {};
  for (const key of keys) {
    if (!Object.hasOwn(descriptors[key], 'value')) throw new TypeError(`${name} must contain data properties`);
    copy[key] = descriptors[key].value;
  }
  return copy;
}

function boundedInteger(value, name, min, max) {
  if (typeof value !== 'number' || !Number.isInteger(value)) throw new TypeError(`${name} must be an integer number`);
  if (value < min || value > max) throw new RangeError(`${name} must be ${min}..${max}`);
  return value;
}

function scaledOdds(value, name) {
  if (typeof value !== 'string' || !/^(?:0|[1-9]\d*)(?:\.\d{1,4})?$/.test(value)) throw new TypeError(`${name} must be a canonical decimal string with at most four fractional digits`);
  const [whole, fraction = ''] = value.split('.');
  if (whole.length > 7) throw new RangeError(`${name} must be between 1 and 1000000`);
  const scaled = BigInt(whole) * ODDS_SCALE + BigInt(fraction.padEnd(4, '0'));
  if (scaled < ODDS_SCALE || scaled > MAX_SCALED_ODDS) throw new RangeError(`${name} must be between 1 and 1000000`);
  return scaled;
}

function chooseCount(n, k) {
  const smaller = Math.min(k, n - k); let count = 1n;
  for (let index = 1; index <= smaller; index++) count = count * BigInt(n - smaller + index) / BigInt(index);
  return count;
}

/** Iterative unordered k-subsets of indices; each selection occurs once per line. */
export function unorderedCombinations(n, k) {
  boundedInteger(n, 'n', 0, REFERENCE_LIMITS.maxSelections);
  boundedInteger(k, 'k', 0, n);
  return (function* enumerate() {
    if (k === 0) { yield []; return; }
    const indices = Array.from({ length: k }, (_, index) => index);
    for (;;) {
      yield [...indices];
      let pivot = k - 1;
      while (pivot >= 0 && indices[pivot] === n - k + pivot) pivot--;
      if (pivot < 0) return;
      indices[pivot]++;
      for (let next = pivot + 1; next < k; next++) indices[next] = indices[next - 1] + 1;
    }
  })();
}

function halfUp(numerator, denominator) {
  const integer = numerator / denominator, remainder = numerator % denominator;
  return integer + (remainder * 2n >= denominator ? 1n : 0n);
}

/**
 * Enumerate separately paid folds, round EACH positive cash line half-up once,
 * then add groups. Lost takes precedence over Pending within a line.
 * The hard 10,000-line bound is this reference's resource limit, not a book rule.
 */
export function cashLedger(groups, selections, options = {}) {
  const settings = dataRecord(options, 'options', ['maxLines'], []);
  const maxLines = boundedInteger(settings.maxLines === undefined ? REFERENCE_LIMITS.maxLines : settings.maxLines, 'maxLines', 1, REFERENCE_LIMITS.maxLines);
  const entries = denseArray(selections, 'selections', 1, REFERENCE_LIMITS.maxSelections).map((value, index) => {
    const entry = dataRecord(value, `selections[${index}]`, ['odds', 'status']);
    if (!STATES.has(entry.status)) throw new TypeError(`selections[${index}].status must be won, lost or pending`);
    return { scaledOdds: scaledOdds(entry.odds, `selections[${index}].odds`), status: entry.status };
  });
  const seenFolds = new Set();
  const planned = denseArray(groups, 'groups', 1, entries.length).map((value, index) => {
    const group = dataRecord(value, `groups[${index}]`, ['fold', 'stakeMinor']);
    const fold = boundedInteger(group.fold, `groups[${index}].fold`, 1, entries.length);
    if (seenFolds.has(fold)) throw new RangeError('paid fold sizes must be distinct');
    seenFolds.add(fold);
    if (typeof group.stakeMinor !== 'bigint') throw new TypeError(`groups[${index}].stakeMinor must be BigInt minor units`);
    if (group.stakeMinor <= 0n) throw new RangeError(`groups[${index}].stakeMinor must be positive`);
    return { fold, stake: group.stakeMinor, lineCount: chooseCount(entries.length, fold) };
  });
  // Validate and count the complete requested ledger BEFORE entering an iterator.
  const requestedLines = planned.reduce((sum, group) => sum + group.lineCount, 0n);
  if (requestedLines > BigInt(maxLines)) throw new RangeError(`requested ledger has ${requestedLines} lines; limit is ${maxLines}`);
  const outputGroups = [], rows = [], counts = { won: 0, lost: 0, pending: 0 };
  let totalCost = 0n, settledReturn = 0n, scenarioReturn = 0n;
  for (const [groupIndex, group] of planned.entries()) {
    const groupRows = [], groupCounts = { won: 0, lost: 0, pending: 0 };
    const denominator = ODDS_SCALE ** BigInt(group.fold), cost = group.stake * group.lineCount;
    let known = 0n, possible = 0n;
    for (const indices of unorderedCombinations(entries.length, group.fold)) {
      let hasLoss = false, hasPending = false, numerator = group.stake;
      for (const index of indices) {
        const entry = entries[index]; numerator *= entry.scaledOdds;
        hasLoss ||= entry.status === 'lost'; hasPending ||= entry.status === 'pending';
      }
      const state = hasLoss ? 'lost' : hasPending ? 'pending' : 'won';
      const amount = state === 'lost' ? 0n : halfUp(numerator, denominator);
      if (state === 'won') known += amount;
      possible += amount; groupCounts[state]++;
      const line = { indices, status: state, stakeMinor: group.stake.toString(), returnMinor: state === 'pending' ? null : amount.toString(), conditionalReturnMinor: state === 'pending' ? amount.toString() : null };
      groupRows.push(line); rows.push({ ...line, indices: [...indices], groupIndex, fold: group.fold });
    }
    const pending = groupCounts.pending > 0;
    outputGroups.push({ groupIndex, fold: group.fold, stakeMinor: group.stake.toString(), status: pending ? 'pending' : 'settled', lineCount: Number(group.lineCount), totalCostMinor: cost.toString(), settledReturnMinor: known.toString(), returnMinor: pending ? null : known.toString(), netMinor: pending ? null : (known - cost).toString(), conditionalReturnMinor: pending ? possible.toString() : null, conditionalNetMinor: pending ? (possible - cost).toString() : null, counts: groupCounts, rows: groupRows });
    totalCost += cost; settledReturn += known; scenarioReturn += possible;
    for (const state of STATES) counts[state] += groupCounts[state];
  }
  const pending = counts.pending > 0;
  return { status: pending ? 'pending' : 'settled', lineCount: Number(requestedLines), totalCostMinor: totalCost.toString(), settledReturnMinor: settledReturn.toString(), returnMinor: pending ? null : settledReturn.toString(), netMinor: pending ? null : (settledReturn - totalCost).toString(), conditionalReturnMinor: pending ? scenarioReturn.toString() : null, conditionalNetMinor: pending ? (scenarioReturn - totalCost).toString() : null, counts, groups: outputGroups, rows };
}

function gcd(a, b) { while (b !== 0n) [a, b] = [b, a % b]; return a; }

/**
 * Exact UNROUNDED sum of all fixed-fold odds products: coefficient of x^fold in
 * product(1 + odds[i] * x). O(n * fold) updates, no enumeration or cash rounding.
 * It is NOT a shortcut for the rounded ledger or a statement about faster exact
 * rounded algorithms. fold=0 is the mathematical empty-product coefficient 1.
 */
export function unroundedFoldSum(odds, fold) {
  const prices = denseArray(odds, 'odds', 1, REFERENCE_LIMITS.maxSelections).map((value, index) => scaledOdds(value, `odds[${index}]`));
  boundedInteger(fold, 'fold', 0, prices.length);
  const coefficients = Array(fold + 1).fill(0n); coefficients[0] = 1n;
  prices.forEach((price, index) => {
    for (let degree = Math.min(index + 1, fold); degree >= 1; degree--) coefficients[degree] += price * coefficients[degree - 1];
  });
  const numerator = coefficients[fold], denominator = ODDS_SCALE ** BigInt(fold), common = gcd(numerator, denominator);
  return { numerator: (numerator / common).toString(), denominator: (denominator / common).toString() };
}
