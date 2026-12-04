# WLR band display geometry

The display selector offers Original, Segments (default) and Zigzag. It changes
only the upper/lower plots; the original `priceBandMap`, midline, candle styles,
H1 scoring, stop zones, wedge detector and TK V2 still use their original data.

Segments joins points while both rails fit within a target 0.20 prior ATR14.
Two closed bars outside the target lock the last feasible endpoint. Zigzag
looks for a 0.20 ATR reversal on either rail, confirmed by two closed bars.
It also enforces a wider 0.80 ATR geometric guard to avoid a long curved trend
being replaced by a misleading chord. Both rails use shared timestamps, so
nonnegative band widths remain nonnegative under interpolation. At 96 bars,
a segment is closed to bound runtime. Missing values/time gaps restart a group.

Confirmed segments are solid, the unfinished tail is dashed and can be redrawn.
The turn timestamp is NOT the signal availability timestamp: `confirmedAt` is
the bar-close timestamp when the geometry becomes knowable. Backtests must use
`confirmedAt`, never the historical endpoint time. Prefix tests check that
appending future data cannot move already confirmed geometry, assuming the same
source history. Provider corrections or loading a different history start can
change the reconstruction. The unconfirmed tail may exceed the target error.

The independent mode preference is saved locally and also included in full
Save setup. A newer explicit full setup takes precedence over an older mode
preference. This feature does not repair unrelated GEX/quota save failures.

Historical shape comparison (not a trading backtest): 21,059 SPYUSDT M15 bars,
2026-04-06 through 2026-11-12. Segments: 4,144 confirmed segments, mean absolute
deviation 0.061 ATR, max including provisional tails 0.239 ATR. Zigzag: 2,021
confirmed segments, mean 0.216 ATR, max 0.800 ATR. Median endpoint-to-confirmation
lag: 3 M15 bars in both modes; Zigzag P90: 6 bars. Fewer visible corners is not
evidence of improved trade performance.

Reproduce from repo root: generate the existing adaptive research dataset with
`node netflow-stumpy/research/spy-adaptive/dataset.mjs`, then run
`node netflow-stumpy/research/wlr-band-shape-evaluate.mjs`. Exact sample coverage
depends on the repository's current archive; the JSON report records the run.
