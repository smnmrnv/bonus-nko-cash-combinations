# Exact cash-combination examples for JavaScript

Small, dependency-free reference code for an ordinary cash combination ledger. It lists each paid line, multiplies decimal odds exactly, rounds each line once, and sums the resulting integer minor units. A separate dynamic-programming helper calculates an **unrounded** fixed-fold sum without listing the combinations.

Use this to learn or check the arithmetic behind a combination worksheet. It is not a prediction model, a Google Sheets template, or an operator settlement system.

## Run

Requires Node.js 18 or later. No installation, account, API key, or network request is needed.

```sh
node examples.mjs
node --test cash-combinations.test.mjs
```

## Two folds paid separately

```js
import { cashLedger } from './cash-combinations.mjs';

const selections = ['1.25', '1.50', '2.00', '2.40'].map(odds => ({
  odds,
  status: 'won',
}));

const result = cashLedger([
  { fold: 2, stakeMinor: 10000n },
  { fold: 3, stakeMinor: 10000n },
], selections);

console.log(result.lineCount);       // 10
console.log(result.totalCostMinor);  // '100000'
console.log(result.returnMinor);     // '402250'
console.log(result.netMinor);        // '302250'
```

With a currency that has 100 minor units per unit, this is ten lines at 100.00 each: cost 1,000.00, return 4,022.50 including stake, net 3,022.50. It is a fictional example, not a quoted ticket or an offer of profit.

The doubles are AB, AC, AD, BC, BD and CD. The trebles are ABC, ABD, ACD and BCD. Paying for one group does not pay for the other. The same selection can appear in several paid lines; the lines are not independent events.

## Pending does not mean won

Change selection D to `pending` in the same example:

```js
selections[3].status = 'pending';
const result = cashLedger([
  { fold: 2, stakeMinor: 10000n },
  { fold: 3, stakeMinor: 10000n },
], selections);
```

The known settled return is `'111250'`. The final `returnMinor` and `netMinor` are `null`; the conditional return is `'402250'` **only if every currently pending selection wins**. If D loses instead, the final return is `'111250'` and net is `'11250'`.

A line containing a lost selection is lost even if another selection is pending. A line with no loss and at least one pending selection remains pending. Only an all-won line contributes to the known settled return.

## Why rounding belongs to each paid line

For those four prices, at **one minor unit per line**, the six separately rounded doubles return 20 minor units and the four separately rounded trebles return 22. Total return is **42**, cost is 10, net is 32.

The unrounded sums are 18.775 and 21.45 minor units. Rounding each group total produces 19 + 21 = 40, and rounding the unrounded grand total also produces 40. Neither matches 42. A smaller three-selection example at prices 1.40, 1.45 and 1.55, paying 100 minor units on every nonempty subset, returns 1,400 when lines are rounded separately; its unrounded grand total is 1,399.4.

The model uses exact integer/rational arithmetic and positive half-up rounding **once after multiplying the entire paid line**, never after each selection. Other rounding rules, deductions or product rules can produce different account settlement.

## API

```js
cashLedger(groups, selections, { maxLines: 10000 });
unroundedFoldSum(odds, fold);
```

`cashLedger` accepts dense arrays with 1–20 selections and 1–20 distinct paid groups. Each selection is `{ odds, status }`: `odds` is a decimal **string** from `'1'` to `'1000000'`, with at most four fractional digits; `status` is `'won'`, `'lost'` or `'pending'`. Each group is `{ fold, stakeMinor }`: the fold is an integer from 1 to the selection count and `stakeMinor` is a positive `BigInt` in the chosen currency's smallest unit. A fold of 1 is a paid singles group.

The total number of rows is checked before enumeration. The default and hard maximum are 10,000 rows; `maxLines` can lower that limit. Invalid types, sparse arrays, repeated folds, unsupported object fields, out-of-range values and oversized ledgers throw an error. Decimal strings must be untrimmed, without a leading plus sign, leading zeroes, commas or exponent notation. Inputs are not mutated.

The result contains aggregate totals, `counts`, per-group summaries and individual `rows`. Row indices refer to the zero-based input selection indices. Money values are decimal **strings of integer minor units**, or `null` for an unresolved final result, so the result can be passed to `JSON.stringify`. `settledReturnMinor` is the known return from won lines; `returnMinor` and `netMinor` become final only when the ledger has no unresolved lines. `conditionalReturnMinor` and `conditionalNetMinor` assume every pending selection wins, including returns already known; they are `null` when that row, group or ledger is already settled. Net subtracts the full cost of all paid lines.

### Unrounded sum without enumeration

```js
import { unroundedFoldSum } from './cash-combinations.mjs';

unroundedFoldSum(['1.25', '1.50', '2.00', '2.40'], 2);
// { numerator: '751', denominator: '40' } = 18.775
```

The coefficient of `x^k` in `∏(1 + odds[i] × x)` is the sum of all k-fold odds products. Updating coefficients from high to low calculates it in O(n × k) arithmetic steps and O(k) coefficient slots. This is the elementary symmetric polynomial recurrence; the size and cost of the exact integers also grow with the inputs.

`unroundedFoldSum` returns a reduced rational as numerator/denominator strings. Fold 0 returns the mathematical empty product 1, not a paid bet. It does not interpret won/lost/pending states, apply stake, or round line returns. **It is not a shortcut for the separately rounded cash ledger.** Enumeration here is a straightforward reference implementation, not a claim that every exact rounded algorithm must enumerate every line.

## Boundaries

There are no voids, pushes, bankers, dead heats, free bets, bonus boosts, taxes, deductions, stake caps, account eligibility checks or operator integrations. The module has no storage, telemetry or network access. The caller chooses the currency unit and must check the actual product's settlement and rounding rules. 18+; gambling involves risk.

For a manual browser calculator and worked explanations, see the related [BONUS NKO system-bet calculator](https://bonusnko.ng/tools/system-bet-calculator/). Its supported inputs differ from this code; this repository does not reproduce the website or establish how any bookmaker settles a ticket.

## Origin and reuse

Published by BONUS NKO team. The code and documentation were created with AI assistance; arithmetic and boundary checks are reproducible in the included tests. No human review, operator approval, traffic result or affiliation with a bookmaker is claimed.

Related public questions that motivated the examples: [combination sums and rounding](https://math.stackexchange.com/questions/3033668/is-there-a-formula-to-get-the-total-wins-from-odds-combination) and [four selections with doubles and trebles in a worksheet](https://www.reddit.com/r/sportsbook/comments/1hvai65/using_google_sheets_to_create_a_round_robin/). This repository is a separate implementation, not a posted answer on either forum. It does not claim that existing answers or linked videos are inadequate.

The MIT license in this repository covers only these newly authored reference files. It grants no license to the BONUS NKO production website, offer database, operator names or third-party evidence and images.
