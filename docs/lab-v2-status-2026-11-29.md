# RMWeather LAB V2 — verified small-sample results and zero-cost stop

Current checkpoint: [M0 local readiness and 10/minute playback review](lab-v2-m0-readiness.md).
Owner approved the Operational framework and 20% account reserve, not execution.
M0 local checks complete; Billing/private bindings and M1 authorization still missing.
Latest regression checkpoint: **203 tests passed**. No cloud execution or Public changes.

Next-stage proposal: [Operational resource budget and phased Manual Cloud Test](lab-v2-manual-cloud-readiness.md).
Planning only; no execution flags, active quotas, workflows or gateway source changed.
Cloud remains blocked pending owner billing evidence and explicit phase approval.

Current offline checkpoint: [chunk/retention and protected-request efficiency](lab-v2-offline-efficiency.md)
with **199 passing tests**. No cloud execution, deployment, new forecast download
or Public/LAB V1 source changes. Earlier numeric test checkpoints below are historical.

Latest continuation: [120-hour configuration, cached Local Preview and resource/cost review](lab-v2-120h-resource-plan.md).
The final LAB V2 target is now **120 hours / 5 days**, superseding the earlier
168-hour target. Operational design is **4 runs/day**, separate from the
unchanged **2-run/day PoC**; all cloud/schedule/Public integration gates remain off.
The local preview is left running for the owner's requested UI review.
The test/result narrative below records the preceding PoC checkpoint.

Updated 29 November 2026, Asia/Bangkok. Work remains on `codex/lab-forecast-v2`
in both repositories. No Public push, merge, pipeline change, dataset upload,
deployment or APK release was performed.

## Verified results

`git fetch origin main` succeeded. Production remains
`718fb7a17c298244da6f92862212ad3d13dc26fc`. Gateway baseline remains
`0682a10171f825a49b807a19422d1cca2e2090f2`. All **207 original tracked main
repository files** remain byte-identical; the deployed gateway source/build
entry are unchanged. Live Public manifest returned 200 with all **10 models**;
anonymous existing LAB manifest returned 401 and `no-store, private`.

Real inputs decoded with ecCodes **2.50.1**, explicit run **2026-11-28 00 UTC**:

| Input | Distributed grid | Crop | Valid interval | Outcome |
| --- | --- | --- | --- | --- |
| ECMWF IFS surface GRIB2 | 0.1° | 100–101E, 7–8N; 11 × 11 | 00–03 UTC / 07–10 Bangkok | Rain accumulation + instantaneous 10m U/V decoded |
| NOAA GFS GRIB2 | 0.25° | Same bounds; 5 × 5 | Same interval | Rain accumulation + instantaneous 10m U/V decoded |

ECMWF's actual file requires **`-sfc`** at 0.1°. Its official documentation
confirms 0.1° distribution, the surface/pressure split and approximately two-hour
additional latency relative to 0.25°. This is distributed grid spacing, not a
claim that interpolation improves the original forecast.

Sources reviewed for this private PoC:
[ECMWF Open Data](https://www.ecmwf.int/en/forecasts/datasets/open-data),
[0.1° documentation](https://confluence.ecmwf.int/spaces/DAC/pages/738041087/ECMWF+open+data+what+s+new+at+0.1%C2%B0),
[file names](https://confluence.ecmwf.int/spaces/DAC/pages/738041084/ECMWF+open+data+file+naming+and+formats),
[licence/attribution](https://apps.ecmwf.int/datasets/licences/general/),
[NOMADS](https://nomads.ncep.noaa.gov/),
[NOAA reuse and appropriate access](https://www.weather.gov/disclaimer).
ECMWF attribution/CC BY 4.0 and modification information are shown in the private
view; NOAA products are labelled as processed PoC output, without suggesting
official endorsement. No paid delivery agreement or subscription was entered.

No WeatherNext 3 source, GEE/Zarr access or additional Open-Meteo request was used
by V2. Public and LAB V1's pre-existing sources remain untouched.

## TLS and exact additional-run allowance

The Windows Python default CA path initially rejected ECMWF's certificate chain.
The fix uses the OS trust store plus maintained `certifi`, retaining
**`CERT_REQUIRED` and hostname verification**. An explicit TLS handshake passed
before starting the extra run (TLS 1.2). Certificate validation was never disabled,
and no `verify=False`, insecure curl flag or browser-warning bypass was used.

Two normal local reservations had already been used. The owner first chose to
wait, then explicitly authorised **one additional ECMWF run for today**. That
later authorisation was applied exactly once:

- 4 source requests; **8,602,222 bytes ≈ 8.20 MiB**, below the 12 MiB cap.
- Source: primary ECMWF server. An official mirror was unnecessary after TLS
  validation succeeded. No endpoint/account rotation was used to bypass a limit.
- A durable local record marks the one-off grant used, complete and inactive.
- Default daily budget remains **2**, with no automatic exception renewal.
- The private source activation file was returned to the committed off defaults.
- No more forecast downloads were attempted after this successful extra run.

Earlier failures were charged conservatively and not refunded. The extra-run
byte count is not presented as the total traffic from every earlier attempt.
The local ledger uses UTC days (reset at 07:00 Bangkok); the one-off authorisation
is also recorded against its Bangkok calendar date.

NOMADS returned one byte-identical APCP message twice. Only exact duplicate bytes
are discarded. Different records for the same variable remain an error. GRIB2
messages are decoded from bounded in-memory framing to avoid cached native FILE
handles locking temporary files on Windows. Missing rain remains null; zero is
preserved. No single deterministic run is converted to a rain probability.

## Private LAB interface and isolation checks

New `lab_v2/ui.js`/`ui.css` mount **inside the existing authenticated LAB** in a
workstation-only preview. Original files are instrumented in HTTP responses by
the preview harness; their tracked source and Production output are unchanged.

Verified on desktop and a 390 × 844 viewport:

- ECMWF/GFS selection using the real cached samples.
- Correct 3h mean rain, 3h accumulation, native grid metadata and Bangkok time.
- Model U/V drives the existing isolated animated-wind engine.
- Map point popup shows model/date/interval, rain rate, accumulation and wind.
- Probability is visibly unavailable. Playback is disabled for the single
  available interval instead of fabricating additional frames.
- Data are explicitly labelled historical PoC output, not current monitoring or
  a full operational forecast. Outside the crop there is no model extrapolation.
- Private modal focus/keyboard controls, UI above the wind canvas, return to LAB
  V1 and logout back to the unchanged two-layer Public map.
- Private cache paths return 404. With V2 master disabled, V2 returned 503 while
  the authenticated original LAB remained 200. Logout then revoked that session
  (401). Test login used disposable fixture credentials, not the owner's Secret.

The preview uses the actual existing LAB authentication implementation with
in-memory test R2 objects; it is not evidence of a newly deployed cloud service.
The existing live gateway's anonymous denial was separately checked as above.
No private arrays are committed, published as artifacts or sent to a public cache.

To start the local developer preview after reviewing the source:

```powershell
node lab_v2/preview.mjs --fixture-auth
```

It binds **127.0.0.1:8766 only**, uses cached datasets, and uses disposable
`lab-test` / `preview-only-pass` authentication. It never reads the Production
password or downloads a forecast. This test credential is not deployed and must
not be used as cloud authentication. It can be stopped after the owner's local review.

## Zero Additional Cost: enforced stop for cloud work

The owner's permanent additional spending limit is **0 THB**. Configuration locks
out paid services, Codex-credit purchasing and unverified cloud execution.
Cloud execution remains false; a server-side cost-verification flag must also
pass before any V2 R2/auth work. Neither a JavaScript flag nor a browser session
can enable these server gates.

The two V2 workflow jobs permit only `workflow_dispatch` in a **Public repository**
on standard `ubuntu-latest`, with `contents: read`. No schedule, artifact upload,
Actions cache, Pages deployment or APK release is included. Account-wide R2 cost
verification is checked before source intake or decoder installation. Workflow
files are not promoted to the default branch to obtain a Run button.

[GitHub documents standard hosted runners as free for Public repositories](https://docs.github.com/en/actions/reference/runners/github-hosted-runners).
[Cloudflare R2's free tier is monthly and usage beyond it is billable](https://developers.cloudflare.com/r2/pricing/).
Its public price table does **not** prove available allowance in this account.

**Account-wide R2 usage and incremental Sites hosting costs cannot currently be
verified through the available tools. Cloud deployment, Secret/environment setup,
R2 uploads and further provisioning have therefore stopped.** No claim is made
that an arbitrary new cloud deployment is guaranteed free.

Before this stricter cost policy arrived, an owner-only, unpublished preview
registration was created, ID `appgprj_6b0b63171c148191af76d816161ac29a`, in local
folder `D:\LAB Emission\RMWeather-LAB-V2`. No code version, dataset, runtime
Secret or deployment was pushed to that registration. Do not create it again,
change its access, publish it or attach more cloud resources without satisfying
the zero-cost requirement. It has no verified live preview URL to deliver.

No billing/subscription upgrade, paid API, additional Codex-credit purchase or
non-standard/private-repository Actions run was performed. V2 forecast testing
used local computation and official open data only. Public's existing workflows
and resources were not disabled or reconfigured to make room for V2.

## Current test record and files

**177 tests pass**: 55 Python, 92 main-repository Node, 30 gateway Node. Syntax
checks also pass. Tests cover cumulative/mean units, native-grid mismatch,
duplicate/truncated GRIB handling, master/source/zero-cost gates, durable caps,
the one-off allowance and restoration, concurrent reservations, two-model pinned
manifests, auth/logout, corrupt data and Public failure isolation.

Main additions/changes are confined to the two `lab-v2-*-poc.yml` workflows,
`lab_v2/`, V2 tests and V2 documentation. New continuation files include
`local_poc.py`, `preview.mjs`, `ui.js`, `ui.css` and `poc-evidence.json`.
Gateway changes remain in `worker/lab-v2.js`, its environment example and
`tests/lab-v2.test.mjs`; deployed `worker/access.js` and its build are unchanged.

`lab_v2/poc-evidence.json` contains **audit metadata/hashes only**, not forecast
arrays or credentials. Data, decoder environment, local budget and preview
control remain under ignored `data/lab-cache/v2/`, excluded by the unchanged
Public packager. Removal/rollback instructions remain in the initial isolation
report; additionally remove the new V2 UI/preview modules and local caches only.

## Work deliberately not represented as complete

- No cloud V2 deployment or live owner-account cloud integration test.
- No full-domain native-grid 120-hour collection/storage implementation.
- No quantitative ensemble probability input or forecast-skill calibration.
- No Production integration/promotion, default-branch workflow merge, new APK,
  or physical Android/iOS device test.

These boundaries follow the source/resource and zero-additional-cost constraints.
Do not enlarge source budgets, storage or services to finish them automatically.
