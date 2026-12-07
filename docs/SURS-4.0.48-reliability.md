# SURS Pro 4.0.48 — engineering release
Baseline main: e9a80541cc5018867397b81bceb91dff70d918ac (4.0.47).
My Store baseline: 19895309cb9e121e4d7d41856b272c12e3d6e6e2 (3.7.0).
Implementation: PR #127. No change to ranking weights or international streaming selection.

## Delivered
- Equivalent Raw and jsDelivr hybrid mirrors; bounded deadlines, one callback, monotonic cache selection, validated pruning of expired independent evidence.
- Equivalent Hot/Docs mirrors, no extra healthy-path paid API calls.
- Actual-checkout and dependency guards, reservation/attempt guards, reproducible build and synchronized version.
- Paid KP budget reservation prior to requests; failed runs conservatively retain reserved spend.
- Validated unchanged Hot feed can refresh after six hours. Separate collection attempt and last successful catalog timestamps, bounded cross-workflow recovery on scheduled Streaming success.
- Existing diagnostics expanded; no new client background requests.
- Regression tests for mirror failures, timeouts, old evidence, concurrent Git changes, 100 native storefront switches, and real stored hybrid data.

## Same-code verification
Compared with baseline: world-streaming catalog, adaptive cache and policies, generic shelf loaders, Russian chronology, ranking math before shouldPublish, Hot builder before main, documentary builder, streaming and hybrid Python builders, editor: all unchanged byte-for-byte in the inspected regions.

## Retrospective (published snapshots, descriptive only)
All seven snapshots use Hot Discovery 6.0; age measured in UTC calendar days, quality is mean of published TOP-10 surs_hot_quality, overlap is against previous sampled TOP-10.
| UTC date | commit | items | top-10 age | top-10 quality | overlap |
|---|---|---:|---:|---:|---:|
| 2026-11-30 | 9a1fa82c | 22 | 22.5 | 7.920 | - |
| 2026-12-01 | 5210a72f | 23 | 22.4 | 7.903 | 9 |
| 2026-12-03 | e2809250 | 21 | 22.8 | 7.799 | 8 |
| 2026-12-04 | 1d1d850f | 19 | 23.8 | 7.805 | 10 |
| 2026-12-05 | f438ae7c | 19 | 21.7 | 7.777 | 9 |
| 2026-12-06 | 77d5f4d7 | 17 | 22.8 | 7.779 | 9 |
| 2026-12-07 | b3698a57 | 18 | 24.7 | 7.937 | 8 |

This is not viewer behavior or a causal counterfactual. Historical publication gaps and absence of independent outcome labels prevent a reliable time-to-discovery or precision/recall claim. No ranking change recommended. Keep any extended candidate-history study separate.

## Release gates and limits
- CI, reproducible build, real stored hybrid data and version/SHA consistency before rollout.
- Physical Android TV / iOS / Mac navigation, RAM and timing remain device validation tasks; VM fixture is not a real-device benchmark.
- GitHub startup_failure with zero jobs cannot be repaired inside a job; independent schedule recovery is bounded but cannot guarantee GitHub availability.
- Public Kinopoisk API Unofficial default advertised 500/day; application cap remains 210/day, 45/run; actual account quota not independently verified. PoiskKino quota logic unchanged.
- MDBList reported sources.mdblist=false and calls=0; builder key absent/empty at run, no new source enabled.
- No change to user settings; no new servers. Workflow recovery adds gated CI executions, not permanent client polling.
- If regression after release: revert only offending changes, regenerate JS and manifest, issue a higher patch (4.0.49), verify canonical My Store revision and immutable SHA. Never downgrade version or force-push main.
