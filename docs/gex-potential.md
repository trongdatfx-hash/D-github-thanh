# GEX 5DTE display

The chart uses the shared Tradytics 5DTE snapshot automatically. File/pasted imports, manual calibration, GitHub tokens, legacy shared-profile fetching and the automatic-source switch are removed from this UI. Existing local files/preferences are not deleted, but old manual profiles cannot become an automatic fallback.

## Call and Put

Green columns are actual `rows.call`; red columns are actual `rows.put`. Both use absolute magnitudes and a common scale. Colours identify option types, not the sign of dealer exposure. This is a side-by-side Call/Put display, replacing the prior net-only columns. The source's signed `net` remains unchanged for calculations and Zero Gamma remains the provider's value.

## Relative potential line

The optional yellow curve models the combined influence of all snapshot strikes:

    U(p) = -sum(net_i * exp(-0.5 * ((p - strike_i) / sigma)^2))

Positive net gamma forms a relative well; negative net gamma forms a barrier. This Gaussian visualization is an explicit modeling choice. It is not a physical energy measurement, a directly observed dealer order book, or an independently repriced gamma curve.

Bandwidth is twice the median adjacent strike spacing within 5% of snapshot spot, with a floor of 0.1% of spot. A fixed grid of 401 prices across +/-7% of source spot is evaluated and normalized by its maximum absolute value. Contributions include every source strike, including those hidden by the display filter. This normalization and bandwidth are fixed per source snapshot, independent of chart zoom and the 1/3/5% column filter. Rendering projects both strike and potential grid to the target using the snapshot's fixed mapping.

The vertical coordinate is price. Horizontal displacement from the GEX axis is relative U: wells to the left, barriers to the right. Yellow distinguishes U from the green/red option-type legend. U=0 is not Zero Gamma. The toggle is initially off and persists through reload and Save setup; disabling the whole GEX layer also hides U.
