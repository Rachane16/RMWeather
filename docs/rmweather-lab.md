# RMWeather LAB — phases 0 and 1

LAB is an authenticated test workspace inside the existing RMWeather website.
Public forecasts, radar, CCTV, water, model colours and map settings stay public
and independent. Enter with **LAB** at the end of the category bar. The login uses
the gateway's existing configured account; no password is embedded in the site.
The 30-minute session lives in memory only. Reloading the page requires login.
**Exit LAB and return to Public** revokes the server session and clears private
DOM content, pending reads and in-memory data. Closing the dialog only hides it.

## Verified baseline (29 November 2026)

Repository baseline: `51184a8e4fbc02c535f07266b77bed379a10c0e6`.
Gateway baseline: `54d47ea979c85dc1c122a1eb78f742df0b3f100c`.
Before changes, 77 JavaScript tests, 31 Python tests and 8 gateway tests passed.
The remote main branch matched this checkout. The audit checked index/app,
development rendering/data/access, model palettes, precipitation legend,
workspace controls, map engine, updater, public packaging, both workflows,
forecast collection/transfer, Android wrapper and gateway source/tests.

- Ten public models; Open-Meteo `precipitation`, 10 m wind speed and direction.
- Preceding three-hour mean rain in mm/h; U/V mean wind in m/s is already stored.
  `developmentWind` and `WindParticles` exist, but public model wind is not wired
  to the model clock. The independent public GFS wind remains unchanged.
- Forecast download window: 99 hourly inputs, aggregated to 33 three-hour frames
  when data exists. This is not a stored 168-hour hourly forecast.
- Two 1.2-degree grids have 1,116 positions each; eight 3-degree grids have 195
  each. Total 3,792 positions per full cycle; cache TTL 12 hours. Multiplying by
  two gives 7,584 positions/day, **not measured or guaranteed weighted API calls**.
- Public envelope is 82–124E / 6S–30N; native resolution differs from sampling.
- Pages workflow runs every five minutes; the model cache decides upstream reads.
- The public forecast gateway uses anonymous GET on an exact file allowlist.
  Authenticated reads and independent uploader-token writes already existed.
- JSON/base64 snapshot transfer is bounded to 8 MiB (encoded payload, not 8 MiB
  of raw forecasts); larger LAB grids/horizons need sizing and chunking first.
- Existing credentials are salted PBKDF2-SHA256 verifiers in gateway secrets.
  No secret values were changed for LAB. Anonymous protected reads return 401;
  public health returns 200 and CORS permits the production origin only.
- There is no PWA manifest or service worker in this baseline. This phase keeps
  Safari-compatible standard fetch/dialog UI but does not claim a new installable
  iOS PWA or a completed physical-iOS authentication test.
- The old CLPP/province description in `next-development.md` was stale; those
  retired sources stay removed.

## Isolation and authentication

| Path | Permission | Storage |
| --- | --- | --- |
| `/public/data/…` | Anonymous, GET-only | Existing `current.json`, `snapshots/…` |
| `/auth/…`, `/data/…` | Existing session | Existing `sessions/…` |
| `/admin/snapshot` | Existing `UPLOAD_TOKEN` | Existing public-model snapshot |
| `/lab/auth/login` | Exact username/password, rate limited | `lab/attempts/…`, `lab/sessions/…` |
| `/lab/auth/session`, `/lab/auth/logout` | LAB bearer session | LAB sessions only |
| `/lab/data/manifest.json` | LAB bearer session | Empty setup manifest until a LAB snapshot exists |
| `/lab/data/…` | LAB bearer session, exact allowlist | `lab/current.json`, `lab/snapshots/…` |
| `/lab/admin/snapshot` | Separate `LAB_UPLOAD_TOKEN` | LAB snapshot only |

The old and LAB session tokens cannot cross namespaces. LAB sessions expire after
30 minutes, revoke on logout, and are invalidated when the password verifier/salt
changes. Five login attempts per IP per 15-minute window use R2 conditional writes;
LAB counters are independent. Protected responses have `Cache-Control: no-store,
private`. Requests omit cookies and attach Authorization explicitly, so Safari and
Android need no third-party-cookie exception. CORS never uses `*` or credentials.
Cookie-based CSRF is inapplicable; cross-origin requests from other origins fail.

The client never uses localStorage/sessionStorage for credentials. Its form uses
`method="dialog"`, so script failure cannot submit a password into a GET URL.
Late responses are discarded after logout, and pending fetches are aborted.
This phase does not introduce a service worker. Future workers must exclude all
LAB/auth responses and any URLs carrying credentials from cache handling.

## Owner-managed secrets

Keep `AUTH_USERNAME` (owner account `rachane`), `AUTH_PASSWORD_SALT`,
`AUTH_PASSWORD_HASH`, `AUTH_RATE_PEPPER`, `UPLOAD_TOKEN` and `ALLOWED_ORIGIN` in
the existing gateway environment. Set or change the password only through the
owner's gateway secret workflow, updating salt and its PBKDF2-SHA256 verifier
together. Do not put the plaintext password in chat, files, Git, workflow inputs
or client code. Existing configured values are reused; there is no demo login.

Before enabling a LAB uploader in a later phase, the owner must configure a new
`LAB_UPLOAD_TOKEN` distinct from `UPLOAD_TOKEN` and store its matching value in the
dedicated workflow secret. Without it, LAB uploads are rejected; normal login and
the setup manifest remain available. User sessions can never upload snapshots.
Public updater secrets are neither reused for LAB uploads nor exposed to readers.

LAB snapshots require their own schema-1 manifest (`scope: lab`, datasets array)
and health JSON. Allowed forecast filenames are the four planned model IDs.
Uploads retain current/previous LAB snapshots and never read public data as a
fallback. No LAB snapshots have been seeded and no new forecast calls are made
by this phase. Public packaging excludes `lab`, `lab-cache`, `lab-fallback`, and
the existing private-development folders at every depth.

## Next stages — deliberately not enabled yet

Start with cached/mock data, then a common 0.75-degree regional grid (143 points)
for 96–105E / 4.5–12N and the four requested models. Before downloading, implement
persistent weighted-usage accounting and a public-first budget guard. Open-Meteo's
[pricing](https://open-meteo.com/en/pricing) and [terms](https://open-meteo.com/en/terms)
still describe a non-commercial free tier and limits; position counts alone do
not prove remaining quota. There is no new upstream request, schedule or paid
backend in this phase. Budget/429 behaviour, common valid times, complete
accumulation windows and probability definitions must precede real data intake.

The current [WeatherNext 3 docs](https://open-meteo.com/en/docs/google-weathernext3-api)
describe ensemble mean/percentiles; the current collector chooses Ensemble API
for that model. Recheck its exact model ID, endpoint and hourly schema in phase 3,
independently of deterministic models. A deterministic mean is not rain probability.

No experimental feature is promoted to the public model menu. Promotion needs
validation and an explicit owner request. `[lab-only]` commits still run Android
build/device checks, but skip the APK release publishing job; existing installed
Android wrappers receive web UI changes without a new APK. A later APK release
also requires the owner's request. Native app ID and signing setup are untouched.
