# GEX collection schedule

The web uses Tradytics SPX gamma with `dte=5`: contracts expiring within 0–5 days from the source session, including same-day. This is a rolling expiry window, not five stored daily snapshots or only the contract at exactly five days. Collection times follow the six labels observed in the TLADe terminal v3.9.3 on 2026-11-30; this does not import TLADe's data or model.

| Session | America/New_York | Vietnam, EST | Vietnam, EDT |
| --- | --- | --- | --- |
| ASIA | 18:01 on previous calendar day | 06:01 | 05:01 |
| EUROPE | 03:15 | 15:15 | 14:15 |
| PRE-OPEN | 08:00 | 20:00 | 19:00 |
| RTH OPEN | 09:30 | 21:30 | 20:30 |
| OP. RANGE | 10:30 | 22:30 | 21:30 |
| CHARM KICK | 13:00 | 01:00 next day | 00:00 next day |

Source inspected: https://tradelikeadealer.com/terminal/

## Execution

- Collection runs at 09:30, 09:45, 10:00, 10:15 and 10:30 ET, then hourly from 11:00 through 15:00 ET. The ten GEX/DEX pairs use 20 exposure requests on a full session, leaving headroom under the provider's 50-request daily key limit.
- The three cron expressions use the `America/New_York` timezone, so daylight-saving transitions do not require UTC cron edits. GitHub Actions remains best-effort; API quota is shared with direct/manual requests.
- GitHub Actions has two UTC candidates per session, with an America/New_York runtime guard accepting only the correct DST candidate. These checks do not use Tradytics quota.
- ASIA runs Sunday through Thursday evenings, gated by the following NYSE trading day. Other slots are gated by the current NYSE trading day. The calendar covers regular scheduled full-day closures; unscheduled closures are not known in advance.
- Queue delays under 45 minutes are accepted; a job delayed longer is skipped to avoid taking a different session's snapshot. GitHub scheduled jobs are best-effort, not an exact-time service.
- Each eligible slot calls `/options/exposure` twice: once for GEX and once for DEX. Ten paired slots use 20 requests on an ordinary trading day, excluding manual runs and the one-time refresh after a collector configuration change. A push to main touching the collector, schedule or workflow also refreshes the selected expiry scope; snapshot-only data commits do not trigger this job. No automatic retry loop or per-viewer API calls.
- RTH OPEN, OP. RANGE and CHARM KICK request the current New York session. A response from another day, before 09:30, or in the future is rejected. Overnight slots can receive the previous closed session. Missing or unchanged source snapshots preserve the existing source timestamp, ZG and fixed target mapping.
- The collection slot is metadata only; it is not the model timestamp. Publication requires a strictly newer source timestamp. A scheduling change cannot make an unavailable intraday dataset available.
- The web checks the shared GitHub file every 15 seconds. These checks do not call Tradytics. The old 06:35 Vietnam / 09:45 NY collection jobs have been replaced.
