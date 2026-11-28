# RMWeather LAB V2 — isolation audit and bounded GRIB2 PoC

Historical initial audit. Current results and the Zero Additional Cost policy are
in [the updated status report](lab-v2-status-2026-11-29.md).

Initial status: **local, disabled, not deployed; live GRIB2 PoC blocked**. Recorded
29 November 2026, Asia/Bangkok. This work supersedes any earlier automatic Public
integration plan. Tests passing do not authorise a Production merge.

## Production reference and scope

- Main repository: `Rachane16/RMWeather`, branch `codex/lab-forecast-v2`.
- Local `main` and cached `origin/main`: `718fb7a17c298244da6f92862212ad3d13dc26fc`.
- Gateway reference: `0682a10171f825a49b807a19422d1cca2e2090f2`;
  gateway branch also `codex/lab-forecast-v2`.
- `lab_v2/production-baseline.json` records all **207 existing tracked blob IDs**
  and the Production tree. Regression checks verify they remain identical.
- These are the last locally verified references, **not a newly fetched remote
  head**. Fetch and GitHub/web connectors failed during this audit. Fetch again
  and re-audit any new upstream commits before proposing any merge/deployment.
- Pending PR #37 (Android LAB text-input fallback) is preserved on its own branch;
  it has **not** been merged into this work or Production.
- All changes here are new files. Existing `index.html`, 10 Public model options,
  12-hour Public forecast cache, source collectors, palettes, Radar/RainViewer,
  CCTV, rain/water/dam layers, logo, basemap, layout, Android and PWA are untouched.
- Public domain from `scripts/sync_development.py`: **82–124°E, 6°S–30°N**.
  Previous LAB V1's 96–105°E, 4.5–12°N grid is not reused as V2's full domain.

## What this stage implements

`lab_v2/` contains a separate Python pipeline, default-off configuration, resource
policy, GRIB metadata validator and optional JavaScript data/access adapters.
Nothing in Public or existing LAB imports these modules. They are intended for
an explicitly reviewed integration inside the existing LAB, not a second public
website. No visible V2 menu or new Public dependency is introduced in this stage.

Full-domain target remains 168 hours. **This PoC implements only one +3h interval
over 100–101°E, 7–8°N**, no more than a 2° × 2° crop or 441 output points. It
does not claim to deliver a 168-hour native-resolution map yet. Storage tiling,
full-domain sizing, ensemble input and interactive LAB mounting need later work.

ECMWF's **requested** GRIB2 grid is 0.1°. Its proposed `0p1` product path must be
confirmed from the provider before enabling intake. There is no fallback to
0.25°, no 0.1° interpolation claim and no assumption that HRES native resolution
means the free GRIB distribution exposes the same grid. A missing product/index
or mismatched GRIB increment stops the experiment.

ECMWF range requests retrieve selected **global fields**, not a regional GRIB
crop. Their index lengths may exceed the initial 12 MiB cap even for this tiny
output box. The pipeline checks their total size after the index and defers
before fetching any field if the cap is insufficient. This remains a possible
blocker; it does not automatically widen the allowance or request a coarser grid.

NOAA's proposed input is GFS 0.25° NOMADS regional filtering, APCP at surface and
earth-relative 10 m U/V. Both adapters require an explicit UTC model run. Neither
probes many run/URL combinations nor downloads full global GRIB files as fallback.

The decoder checks GRIB2 edition, regular grid, exact spacing, source run/valid
time, units, vertical levels, earth-relative vectors and a complete 0–3h rain
window before committing a result. Rain in metres is converted to mm; GFS
kg/m² is equivalent to mm of water. Mean rate is accumulation / actual 3 hours;
wind remains instantaneous at valid time. Missing values remain null. GRIB run
time and collection time are separate, stored UTC. No new UI time formatter is
introduced; later LAB presentation must use the existing Bangkok formatter.

**Rain probability is unavailable** for these deterministic samples. The adapter
returns an explicit unavailable state. No probability is derived from a single
forecast, model disagreement or rain intensity. WeatherNext 3 is entirely skipped
in V2 until the owner supplies access and permitted usage terms. Public's existing
WeatherNext option and LAB V1 are unchanged.

## Provider terms and actual evidence

Official references to verify before real intake:

- [ECMWF Open Data](https://www.ecmwf.int/en/forecasts/datasets/open-data)
- [ECMWF Open Data client](https://github.com/ecmwf/ecmwf-opendata)
- [NOAA NOMADS](https://nomads.ncep.noaa.gov/)
- [NOAA disclaimer and reuse information](https://www.weather.gov/disclaimer)
- [ecCodes](https://github.com/ecmwf/eccodes-python)
- [GitHub workflow dispatch](https://docs.github.com/en/actions/using-workflows/events-that-trigger-workflows#workflow_dispatch)

Network access was unavailable in this audit; these references and proposed
product paths have **not been newly verified**. Both source licence-review flags
therefore remain false. No provider data were downloaded. Unit fixtures verify
normalisation logic; they are not evidence of real GRIB decoding or live source
availability. ecCodes is not installed locally and has not decoded a real sample.

## Isolation matrix

| Layer | V2 choice | Production relationship |
| --- | --- | --- |
| Python/config/JS | `lab_v2/` only | No Public import or edit |
| Workflows | `lab-v2-ecmwf-poc.yml`, `lab-v2-noaa-poc.yml` | Dispatch only, `contents: read`, 10 min, shared V2 concurrency |
| Environment | `rmweather-lab-v2` | New environment required; no Public Secrets inherited |
| Credentials | `LAB_V2_UPLOAD_TOKEN` only | Cannot use Public/V1 uploader tokens |
| Bucket | New **private** `LAB_V2_BUCKET` | No Public bucket binding or R2 write token |
| Gateway | Separate proposed Worker `worker/lab-v2.js` | Not part of current gateway build/deployment |
| Authentication | Existing LAB session via fixed `/lab/auth/session` check | No password copying, new login or client-only security |
| Manifest/snapshots | `v2/current.json`, `v2/snapshots/<UUID>/…` in private bucket | No Public snapshot names or fallback |
| Cache | Ignored `data/lab-cache/v2/` | Already excluded by unchanged Public packager |
| Errors | V2 fails closed; last-good local result retained | Never substitutes or updates Public datasets |

New Worker bindings are a **proposal**, not configured live resources. The current
Sites hosting/binding capability has not been verified for a second private R2
bucket/service binding. No bucket, token, environment, route, schedule or billing
setting was created or changed. Confirm platform support and free-tier resources
before provisioning; do not attach the Public bucket to make deployment easier.

The only planned shared dependency is existing LAB authentication. V2 bounds
session-check invocations to **10/minute and 120/day** in its own durable ledger,
including invalid-token attempts. Exhaustion disables V2 access only. Shared
account-level Worker/Actions quotas still require measurement before deployment;
unit tests cannot prove cloud-account availability under quota exhaustion.

## Switches and resources

All six flags default false, including `PUBLIC_INTEGRATION_ENABLED`,
`LAB_SCHEDULE_ENABLED` and `WEATHERNEXT3_ENABLED`. This stage rejects enabling
those last three. Master/source/terms checks run before decoding, credential reads
or network work. Server flags independently deny V2 reads/uploads/reservations;
JavaScript is never the security boundary.

Every upstream request must pass a live server reservation check. Master/source
off stops the next request. A request already in progress may take up to its
25-second timeout; cancel the running workflow as part of the emergency stop.
Disabling future dispatch jobs alone does not cancel an already running job.

| Resource | Initial hard bound |
| --- | --- |
| Open-Meteo calls added by V2 | **0**; existing shared 8,500 weighted calls/day policy untouched |
| Source GETs per run | 4 maximum, no automatic retries |
| Transfer per run / day | 12 MiB / 24 MiB, reserved conservatively even on failure |
| Runs per UTC day | 2 total across sources, durable CAS ledger |
| Snapshot | 2 MiB envelope; decoded dataset limit slightly smaller at gateway |
| New private object storage | 31 MiB lifetime data reservations, 1 MiB metadata headroom; no automatic refunds |
| Decoded global field size | 7,000,000 points before array extraction |
| Cropped points | 441 maximum; initial NOAA 25 / ECMWF 121 if those exact grids exist |
| Actions | Dispatch-only Ubuntu, 10-minute timeout; no schedule, cache or artifact upload |

The decoded point cap bounds arrays; it is **not an OS-enforced memory limit**.
ecCodes can allocate native memory. Measure peak RSS on a real sample before
larger trials. Resource accounting is conservative application accounting, not
Cloudflare or GitHub billing telemetry. No paid service is authorised.

For scale, a full 82–124E/6S–30N regular grid has 151,981 cells at 0.1° or 24,505
at 0.25°. Three float32 fields at 168 stored timesteps would take approximately
292 MiB or 47 MiB **before** metadata, masks, JSON overhead, multiple runs and
compression. This is a sizing scenario, not a claim of hourly native output or
measured compressed storage. Full-domain V2 therefore needs a separate tiled/
chunked storage and resource review; it cannot fit the initial PoC snapshot cap.

## Manual execution and GitHub dispatch caveat

Safe dry-run (no credentials, decoder or network):

```powershell
python -m lab_v2.poc plan --model gfs_global --run 2026112800
python -m lab_v2.poc plan --model ecmwf_ifs --run 2026112800
```

`fetch` returns disabled with current configuration. To proceed later, first
verify provider terms/product availability and establish the private V2 gateway
and resource ledger. Enable master/source and reviewed-terms flags on the LAB
branch only; configure dedicated Secrets. Do not pass credentials on a command
line. The CLI commits decoded data only under the ignored private cache, never
uploads it and never prints arrays. Gateway upload support is independently
tested but intentionally not wired into the initial PoC workflows.

GitHub `workflow_dispatch` generally requires the workflow file to exist on the
default branch before it can be triggered on another ref. **Do not merge these
files into Production merely to obtain a Run button.** That requires explicit
owner permission. Until then, the same CLI can run locally with reviewed inputs,
or in a separately approved private test repository/environment. No workaround
using `pull_request_target`, elevated GitHub tokens or public artifacts is added.

## Emergency stop, rollback and removal

1. Set V2 gateway `LAB_V2_ENABLED=false`. V2 requests must return 503 without R2
   or auth calls. Do not change the existing LAB V1 or Public gateway flags.
2. Disable the two V2 workflows/repository activation variables; cancel any V2
   run already active. There are no V2 scheduled events to remove at present.
3. Revoke the V2-only uploader Secret/token. Remove it from the new environment
   and Worker. Do not rotate Public or LAB V1 credentials as part of V2 removal.
4. Stop/disconnect the V2 Worker and its auth service binding. With owner approval,
   delete only the separately named V2 private bucket; verify account/bucket
   identifiers before any irreversible deletion. Never list/delete Public keys.
5. Remove the newly added `lab_v2/`, two `lab-v2-*-poc.yml` files, V2-only tests
   and `docs/lab-v2-isolation.md`. Remove the new gateway `worker/lab-v2*` and
   `tests/lab-v2.test.mjs`. There is no V2 menu/script reference to remove yet.
6. For local rollback switch back to the saved Production commit/branch after
   saving V2 work. Do not force-reset a shared branch or rewrite Production.
   Since no deployment occurred, no live Production rollback is needed.
7. Verify protected blob IDs, all 10 Public models, anonymous Public reads and
   the existing Public regression suite. Later integration/removal must follow
   a separately reviewed PR; never promote V2 automatically after green tests.

## Initial completion limits

Ready: isolation scaffold, bounded manual adapters, metadata processing,
server-enforced gates/budgets, auth relay design and regression/failure tests.
Still blocked: newly fetched Production head, provider terms/grid confirmation,
real GRIB download/decoding, live V2 auth/storage/cloud quotas and integration
inside the authenticated LAB UI. Full-area 168-hour native maps, ensemble
probability and interactive animated-wind rendering are **not complete** in
this PoC. Existing Public and LAB V1 remain functional and independent.

## Test record

Local regression commands: `python -m unittest discover -s tests` (53 pass),
`node --test tests/*.test.js` (92 pass), and in the gateway repository
`node --test tests/*.test.mjs` (27 pass): **172 tests**, no skips/failures.
Tests use synthetic metadata and in-memory R2/auth services, not owner Secrets.
Fault cases cover disabled V2, source/download errors, corrupted GRIB/snapshots,
missing/revoked sessions, gateway outage, exhausted budgets and absent JS modules.
Public's original gateway continues serving its own snapshot in those fixtures.
The unchanged actual Public packager excludes V2 JSON, GRIB and root-level code.
Dry-run plans make zero requests; a real CLI fetch with committed defaults stops
before network/storage work. This is not a live-provider integration test.

Actual external resources used by this stage: **0 provider downloads, 0
Open-Meteo calls, 0 cloud R2 writes, 0 Actions runs, 0 deployments, 0 billing
changes**. Network audit attempts failed before execution/access, and are not
represented as successful remote verification.

## New-file inventory

No pre-existing tracked file was modified. Main repository additions (15):

- `.github/workflows/lab-v2-ecmwf-poc.yml`, `lab-v2-noaa-poc.yml`
- `docs/lab-v2-isolation.md`
- `lab_v2/__init__.py`, `config.json`, `policy.py`, `sources.py`, `grib.py`,
  `poc.py`, `requirements.txt`, `production-baseline.json`, `access.js`, `data.js`
- `tests/test_lab_v2.py`, `tests/lab-v2.test.js`

Gateway repository additions (3): `worker/lab-v2.js`,
`worker/lab-v2.env.example.json`, `tests/lab-v2.test.mjs`.
