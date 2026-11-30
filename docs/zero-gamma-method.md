# Zero Gamma and expiry scope

Zero Gamma (ZG) is a root of total dealer gamma recomputed at hypothetical underlying prices. A change of sign between neighboring strike bars, or a zero in their cumulative sum, is not this root.

For a chosen expiry E and snapshot time t, a conventional OI-based model solves:

    G_E(S) = 0.01 * S² * sum[dealerSign_i * multiplier_i * OI_i * gamma_i(S, IV_i, T_i)] = 0

The sum includes contracts in E. For all expiries, sum contract exposures across those expiries before solving; do not average their individual ZG prices. Hold the snapshot's OI, IV and expiry times fixed while scanning hypothetical S. Gamma depends on time remaining to settlement, particularly for 0DTE; distinguish AM and PM contracts. Dealer position assumptions differ by provider, so an independently calculated OI curve need not match Tradytics.

Find sign-change brackets on a fixed spot grid, refine each bracket, and report missing/multiple roots explicitly. Changing the search domain may reveal another root; changing a display filter must not replace the selected root.

## Current integration

- The collector requests SPX gamma with `dte=5`: **expiries within 0–5 days of the source session**. The raw response is tagged with that request scope; viewers reject older all-expiry files and use a separate cache namespace.
- `levels.flip` is the Tradytics root for that scope and model run. The API documents a flip within 5% of spot, otherwise null. This API search rule is separate from our 3%/5% display selector.
- The selector only filters histogram strikes. ZG and the fixed SPX-to-SPYUSDT mapping remain attached to the snapshot. Range-only events redraw without starting a data refresh. Scheduled refreshes can still install a newer snapshot.
- Source ZG and mapped ZG are shown together in status. Null remains null; the web does not manufacture a root from bars.
- A single-expiry ZG requires a separate `expiry=YYYY-MM-DD` response; same-day scope uses `dte=0`. Aggregated strike rows omit contract IV/OI/expiry detail, so they cannot reconstruct single-expiry roots. The current 5DTE window is aggregated by the provider, including its own flip; the web does not average daily roots.

## References

- Tradytics gamma flip methodology: https://tradytics.com/learn/what-is-the-gamma-flip
- Tradytics exposure API and expiry filters: https://tradytics.com/docs/options-positioning/options-exposure
- Perfiliev's repricing example: https://perfiliev.com/blog/how-to-calculate-gamma-exposure-and-zero-gamma-level/
- Cboe SPX contract specifications: https://www.cboe.com/tradable-products/sp-500/spx-options/spx-specifications
