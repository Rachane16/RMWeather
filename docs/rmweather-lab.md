# RMWeather LAB

RMWeather LAB is the private experimental workspace in the existing website.
Open **LAB**, sign in with the gateway's owner-configured account, then use the
independent regional map. Returning to Public logs out and restores the public
screen without changing its enabled overlays, selected model, camera or basemap.
The original branding, public model palettes and retired-source exclusions remain.

## Implemented scope

- Shared 0.75° geographic sampling grid: 96–105E, 4.5–12N; 13 × 11 = 143 points.
- ECMWF IFS HRES, NOAA GFS, DWD ICON and Google WeatherNext 3 ensemble mean.
- Up to 168 hourly intervals per complete model collection. Actual availability
  governs the horizon; missing values stay null. No fabricated future frames.
- Hourly or preceding-three-hour mean rain rate, using the existing forecast
  palette. Stored precipitation is the preceding-hour amount in mm.
- Accumulation over 3/6/12/24/48/72/168 hours, calculated from complete contiguous
  hourly amounts in one stored model dataset. No extra upstream request.
- Official ECMWF IFS ENS 0.25° precipitation probability: >0.1 mm in the preceding
  hour. It is not HRES deterministic confidence, a daily probability, or an average
  of hourly probabilities. Other three models do not expose this LAB layer.
- Model-specific animated 10 m wind, optional speed shading, and point values.
  Vectors use meteorological FROM direction, U=-s sin(d), V=-s cos(d), in m/s;
  speed shading/readout is km/h. Public GFS wind is independent.
- Timeline with valid-time selection, play/pause, previous/next, current interval,
  speed and a compact mode retaining date/time. Accumulation playback advances
  its start time; incomplete trailing windows are explicitly unavailable.
- Four-model point comparison at the same valid time: hourly rain, wind,
  24/48/72-hour accumulation, mean/min/max/population standard deviation and the
  actual count of available models. Missing runs are not matched by frame index.
  The 24-hour graph uses already stored data; spread is not probability/accuracy.
  Optional cached TMD RadarGIS imagery provides a spatial reference with its own
  source-colour key and timestamp mismatch label; it is never converted to mm.
- Gauge verification import, private forecast export/reimport, MAE/RMSE/bias.
  CSV header: `latitude,longitude,start,end,observed_mm`; timestamps require an
  explicit `Z` or UTC offset. Only complete matching intervals whose collection
  preceded the event are counted. dBZ is never treated as measured millimetres.
  File selection and pasted CSV/JSON use the same validated parser. Pasting and
  copying one forecast model provide an Android WebView fallback without a new
  APK; the original wrapper has no native file-picker handler. Data stays on the
  device, and pending file reads cannot restore results after logout/refresh.
- A network-only installable PWA shell, original-logo icons and safe-area layout.
  Neither authenticated data nor login responses enter a service-worker cache.

## Sources and temporal interpretation

Official documentation checked 29 November 2026:
[ECMWF](https://open-meteo.com/en/docs/ecmwf-api),
[GFS](https://open-meteo.com/en/docs/gfs-api),
[ICON](https://open-meteo.com/en/docs/dwd-api),
[WeatherNext 3](https://open-meteo.com/en/docs/google-weathernext3-api),
[Ensemble Mean](https://open-meteo.com/en/docs/ensemble-mean-api).

The three physical models use `/v1/forecast`; WeatherNext 3 uses
`ensemble-api.open-meteo.com/v1/ensemble` with its ensemble-mean model ID and
summary variable names. Probability is requested with ECMWF in the same batch;
no individual ensemble-member download is necessary for that official product.

Native resolution is distinct from RMWeather's 83 km sampling: HRES 9 km, GFS
surface fields approximately 13 km (the newer docs distinguish 25 km pressure
fields), ICON approximately 11 km, WeatherNext rain/wind approximately 11 km.
Open-Meteo interpolates coarser native time steps to hourly API output. IFS
switches from hourly to 3-hourly after +90h, then 6-hourly after +144h; GFS after
+120h and ICON after +78h use 3-hourly native intervals. This interpolation is
labelled; neither bilinear rendering nor canvas size adds actual resolution.
Nearest source cells and `elevation=nan` avoid land-preference sampling at sea.
Returned source-cell coordinates are retained and checked for ordering.

All stored epoch times are UTC; all user-facing times use `Asia/Bangkok`.
`frames[].start/time` are the interval start/end and valid time. `model_run_at`
remains null when not returned by the actual forecast response. Collection time
is never relabelled as model initialisation; lead time remains unknown then.
A collection uses a frozen time window and rejects misaligned batches. Because
latest-forecast responses do not identify their exact runs, this is not a claim
of a pinned single-run archive; run attribution is explicitly unknown.

## Authentication and storage

Existing salted PBKDF2-SHA256 authentication is reused. Owner password settings
remain in the gateway Secrets, never in HTML, JS, Git, APK, logs or storage.
The 30-minute LAB bearer session is held in memory, with abort/expiry/generation
checks. Reload requires login. Logout clears private data, DOM, map, popups,
wind loops and pending requests, and revokes the server session. Secret rotation
invalidates LAB sessions. CORS permits only `https://rachane16.github.io`;
requests omit cookies and protected responses use `private, no-store`.

| Route | Permission | Namespace |
| --- | --- | --- |
| `/public/data/…` | Anonymous GET | Existing public snapshots |
| `/auth/…`, `/data/…`, `/admin/snapshot` | Existing account/uploader | Existing storage |
| `/lab/auth/…`, `/lab/data/…` | LAB user session | `lab/sessions/`, `lab/snapshots/` |
| `/lab/admin/snapshot` | Separate `LAB_UPLOAD_TOKEN` | LAB snapshots only |
| `/admin/budget` | Public or LAB uploader, never user session | Shared `usage/YYYY-MM.json` |

`LAB_UPLOAD_TOKEN` is separately configured in Sites Secrets and GitHub Actions
Secrets. Public uploader tokens and user sessions cannot upload LAB snapshots,
and LAB uploaders cannot overwrite public snapshots. Password Secrets are
unchanged. No token is printed or packaged.

Manifest schema 1 enumerates model schema 2 files with SHA-256 hashes. Uploads
validate integrity, schema, exact filenames and the encoded 8 MiB payload limit
before an atomic conditional pointer update. Readers pin manifest generations;
current/previous are supported, older requests fail instead of mixing snapshots.
Immutable LAB generations are retained for 30 days for retrospective work.
Paginated delayed GC keeps current/previous and never deletes an in-flight
upload. Local private caches are ignored and excluded from Pages artifacts.

## Budget and updates

The shared durable gateway ledger reserves weighted calls before every upstream
attempt. It includes both the public grid collector and LAB collector, counts
locations × models × variable/time weighting, rounds up, and never refunds failed
requests. Concurrent runners share conditional R2 writes. This is conservative
application accounting, **not a provider-metered usage dashboard**.

Limits: 500/min, 4,500/hour, 8,500/day and 255,000/month. LAB is additionally
limited to 916/day, reserving capacity for the previous public estimate of
7,584/day. Earlier days in the first ledger month are conservatively reserved at
8,500/day. Counters start at deployment; previous-day estimates are not measured
history. Browser point forecasts originate from visitor devices and are not
included in the runner ledger. No claim is made to meter other clients/IPs.
A provider 429 stops that intake; rate-window retries back off and reserve again.
Budget/service failures retain dated complete datasets and expose stale status.
No alternate IPs/accounts, paid services or quota bypass are introduced.

[`scripts/lab_config.json`](../scripts/lab_config.json) owns grid/model/cache
settings. Intake refuses finer grids until the budget policy is deliberately
changed. Four 143-point summary forecasts cost an estimated 572 base calls per
normal cycle with the current variable selection, plus conservatively accounted
retries. Ensembling individual members would require a different estimator.

The isolated **Update private RMWeather LAB forecasts** workflow supports manual
refresh, a 24-hour cache, daily 03:31 Bangkok schedule, concurrency and a 20-minute
timeout. It restores the protected snapshot, validates data, reserves budget,
updates complete models and commits a protected snapshot. A failed LAB run does
not stop the public five-minute workflow. Manual force refresh still obeys caps.

## Verification and delivery boundaries

Python/Node/gateway tests cover UTC/Bangkok boundaries, physical units, shared
coastal grid, nulls and continuity, all accumulation durations, wind vectors,
probability bounds, same-valid-time comparison, pre-event verification,
concurrent accounting, private namespace and package integrity.
Browser QA uses clearly labelled synthetic fixtures before real intake, checks
desktop/phone controls and preserves the public map after logout.

The verification tool is ready for real gauge observations. It does not claim
calibrated forecast skill: forecasts must first be stored before the event and
then matched to observed accumulation intervals. TMD radar is a spatial reference
in Public Mode, not a quantitative dBZ-to-mm verification shortcut.

Android uses the existing live website, application ID and signing system.
`[lab-only]` commits build/device-check the wrapper without publishing a new APK.
The existing APK sees web features on reopening. The network-only PWA requires
connectivity; physical iOS installation and standalone WebKit behaviour must not
be claimed tested unless a physical-device check was actually performed.

Higher-resolution experiments and promotion of private LAB datasets into Public
Mode remain owner decisions after budget and observational validation.
