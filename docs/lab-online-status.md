# RMWeather LAB — Online deployment record

29 November 2026, Asia/Bangkok. This record supersedes the earlier offline-only
checkpoint. Work used the existing GitHub repository/Pages, LAB gateway, runtime
authentication, private storage and Open-Meteo intake. No new service was created.

## Live configuration and evidence

Website: https://rachane16.github.io/RMWeather/ — open LAB and use the existing login.

| Item | Verified result |
| --- | --- |
| Model | ECMWF IFS HRES, `ecmwf_ifs`, Open-Meteo |
| Sampling | 22 × 20 = 440 points; 97.5–103°E, 5.5–10.5°N |
| Source versus sampling | IFS approximately 9 km; displayed sampling approximately 30 km |
| Forecast | 72 consecutive one-hour intervals, 29 Nov 16:00–2 Dec 16:00 Bangkok |
| Collection | 29 Nov 2026, 16:15:41 Bangkok; actual source run remains Unknown |
| Rain forecast | Hourly amount / 1h, mm/h |
| Accumulation | 1, 3, 6, 12, 24, 48 and 72h, complete windows only |
| Probability | Actual provider ECMWF ENS 0.25° product, >0.1 mm in preceding hour, % |
| Model JSON size | 254,077 bytes |
| Encoded upload | 341,139 bytes, four private files; no public forecast artifact |
| Missing rain / probability | 0 / 0 among 31,680 values per field |
| Zero rain | 9,601 values; accepted as valid forecasts, never replaced by missing values |
| Coordinates | 440 requested and 440 returned; all validated with grid/order tolerance |
| SHA-256 | `16c6aa4e0a61f320ec955ff4e97318c531c90aa0ee62278ed46d54ab9bb77a3d` |
| Anonymous LAB request | HTTP 401 |
| Public manifest | HTTP 200, all ten Public models available |

The full dataset remains protected. This document and workflow logs contain
metadata/counts only; they contain neither forecast arrays nor credentials.
Exact model run and provider temporal interpolation cannot be independently
confirmed by this endpoint and are labelled Unknown/unverified in the UI.

## Deployment provenance

- Baseline Public commit: `718fb7a17c298244da6f92862212ad3d13dc26fc`.
- Frontend and manual readiness publication: `3051652c4ef1d411cb1544db7dbe3ee7afc65c65`.
- Authorized real intake configuration: `cb3f609ae9f9cfd2ac66c3b3fbba5946bb06842c`.
- Gateway **version 9**, source `c46754d98b508424daf614f8eac78de90f28d478`.
- Gateway project: `appgprj_6b08022407d081919091e8f288c12213` (existing project).
- Gateway deployment `appgdep_6b0bebc02b148191a83e0d9b28d2e08f`: succeeded.
- Gateway URL: https://rmweather-development-access.rachane-16.chatgpt.site
- Gateway artifact: 25,011 bytes, SHA-256
  `ff4e1e334909f16f1af44b5b137c706eff09ba21bdc3030e71658ce1a9cd1a45`.
- Rollback Gateway **version 8**, source `0682a10171f825a49b807a19422d1cca2e2090f2`,
  saved version `appgprj_6b08022407d081919091e8f288c12213~appgver_a39fcc0986648191a7479d583e2c8242`.

The gateway artifact is built explicitly with `node scripts/build.mjs --lab-simplified`.
`worker/access.js` retains the exact version-8 source for review and rollback;
the default build is the baseline. Do not publish a default/baseline build as
the simplified worker accidentally. The helper packages the flattened Worker;
the deployed service has no cross-repository import dependency.

Transition preserved authenticated legacy reads while restricting new LAB writes
to one complete schema-3 ECMWF generation. The first restore recognized legacy
schema 2 without modifying its remote pointer or treating it as new data.
Validated data were uploaded and promoted atomically before browser acceptance.

## Runs, tests and browser verification

- Initial read-only readiness:
  https://github.com/Rachane16/RMWeather/actions/runs/46246231483 — passed.
- **One real source intake only**:
  https://github.com/Rachane16/RMWeather/actions/runs/46246398520 — passed.
- Online private-data/security/Public audit:
  https://github.com/Rachane16/RMWeather/actions/runs/46247003740 — passed.
- Initial Pages deployment with Public regression checks:
  https://github.com/Rachane16/RMWeather/actions/runs/46246081962 — passed.
- Local checks after scheduling changes: 43 Python, 89 frontend/module,
  3 cross-repository integration, 17 original gateway and 17 patched gateway tests
  = **169 test cases passed**. No new provider data were used by these tests.

Live browser checks passed: existing owner login, real rendered rain/probability,
72h accumulation, last timeline frame, playback wrap/advance, point popup and
Bangkok timestamps. At 390×844, document width remained 390px; compact playback
was 51px high and collapsed layer controls 78px high. Viewport was restored.
No physical Android rebuild/device test was performed or required; Public APK,
PWA service worker, logos, basemap and workflows remain unchanged.

One early audit failed because its default Python User-Agent received HTTP 403
from the hosting layer. Reusing the established gateway request profile fixed it.
Only the read-only audit was repeated; no additional source forecast was fetched.

## Budget and schedule

The existing LAB workflow is active with `31 8,20 * * *`: **03:31 and 15:31
Asia/Bangkok**, two scheduled attempts/day. GitHub can delay scheduled runs.
The first scheduled execution occurs at the next matching time; it has not been
claimed as already observed in this deployment record.

One generation is reused per UTC 12-hour slot, avoiding duplicate intake and
completion-time jitter that would otherwise skip alternating scheduled runs.
Source batches are 20 points with 15-second pauses for additional headroom
alongside Public's existing rate-limited requests. No hourly provider polling.

Limits remain 8,500/day, LAB 916/day, 500/minute, 4,500/hour and **255,000/month**.
The full 440-point request is reserved before the first provider fetch. A durable
CAS guard additionally reserves 7,584/day of remaining Public capacity. Failed
or deferred intake preserves the last complete generation. No retry/refund is
used to hide upstream consumption. Public quota/admission logic is unchanged.

The successful manual run reserved **440 weighted calls** (22 source HTTP batches).
At 16:21:49 Bangkok the shared ledger reported LAB 440, Public 1,971, month 3,459
plus 229,500 conservative prior-day reservations, and 13,197 future Public reserve.
These are internal reservations, not provider-metered totals. Other clients/IP
tenants cannot be measured from this API; the proposed 270,000 cap was therefore
not adopted. In 31-day months, LAB may skip updates when the 255,000 cap would
otherwise compromise future Public capacity.

## Cost and ownership correction

The owner has no separately managed Cloudflare account for this project. Asking
for a personal Cloudflare Dashboard was an incorrect ownership assumption.
The existing Sites deployment provisions its own logical BUCKET binding; an
internal Cloudflare implementation does not create a user Cloudflare account.

Official current hosting terms say Sites hosting is included with ChatGPT Plus
and Pro, and charges are currently waived for Enterprise. Standard GitHub-hosted
runners are free for Public repositories. The inspected GitHub billing page
showed billed usage $0 for the current month. No large/paid runner, LAB artifact
storage, new resource, paid API, plan upgrade, subscription or credits were added.
Work remains subject to existing plan/usage limits rather than buying more quota.

Sources checked 29 Nov 2026:

- https://help.openai.com/en/articles/20001339-creating-and-using-chatgpt-sites
- https://docs.github.com/en/billing/concepts/product-billing/github-actions
- https://open-meteo.com/en/pricing (free non-commercial API, 300,000/month)
- https://open-meteo.com/en/docs/ecmwf-api

## Emergency stop and rollback

1. Disable **only** `lab-forecast.yml` in GitHub Actions, or set the existing
   `LAB_SIMPLIFIED_DOWNLOADS_ENABLED` variable to `false`. Leave Pages/Android alone.
2. Set LAB downloads, transfers and schedule flags false in a new LAB-only commit
   if a persistent stop is required. `LAB_SCHEDULED_RUN` also enforces the schedule
   flag server-side in the Python runner, independently of the browser.
3. Keep the last valid private snapshot; no Public keys/objects need to change.
4. For gateway regression, redeploy saved version 8 using its existing environment
   revision and storage binding. Do not create a replacement service or secrets.
5. If schema rollback needs longer reconciliation, disable/hide only the LAB entry
   using a new LAB-only commit. Never force/reset main or restore old download
   schedules blindly; schema-3 data must not be shown through a schema-2 client.

Local archive branches remain unchanged: RMWeather
`f37b31e5fd19e04e9bf36e85000ca98168ac3fca`, RMWeather-access
`3b6b7b5ecfe28267b4134ad28cc6313cf7b302fa` on `archive/lab-v2-grib2`.
No GRIB2/Zarr/GFS/ICON/WeatherNext/wind LAB workflow was reactivated. Public
retains all ten choices and its original independent datasets and APIs.
