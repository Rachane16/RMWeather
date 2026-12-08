# Public forecast refresh repair

Owner-authorized maintenance, 2026-12-08. Production baseline before this repair:
`d8450efeb5533b80e52866b3b7765eb021e7a9f0`.

The published WeatherNext cache was collected on November 30, with its last valid
frame at December 4 07:00 Bangkok. A December 8 runner log showed TLS handshake
timeouts during refresh for multiple models. Cache restore and publication still
completed, so a green Pages run did not prove model freshness.

The Public forecast downloader now uses the standard runner's curl IPv4 transport
for Open-Meteo only. CA and hostname verification stay enabled; redirects and
per-user curl configuration are disabled. JSON responses have size/time limits.
One retry is allowed for transient transport/server errors, with a new durable
budget reservation before every attempted provider GET. Certificate errors and
ambiguous budget reservations fail closed. No reservation refunds are assumed.

The existing shared urllib reader, LAB downloader, authentication, Gateway and
8500/day budget contract are unchanged. All ten Public models, grids, units and
last-known-good caches are retained. A complete download with future coverage is
required before replacing a model file. Automatic refresh attempts the oldest
cache first; source and run time limits keep outages bounded.

The existing Pages workflow accepts a manual WeatherNext target and optional
read-only connectivity diagnostics. No extra workflow, schedule, hosting, secret,
paid API or service is created. A targeted failed refresh exits unsuccessfully
and is not uploaded; Pages can still deploy existing data. `health.json` records
per-model refresh outcomes instead of implying that an attempt updated all data.

Validation covers reservation ordering, metered retries, rate limits, certificate
failure, endpoint validation, process timeout, stale provider responses, cache
preservation and oldest-cache ordering. The operational check must verify the
published model's collection time and forecast coverage after the manual run.

Rollback: revert this repair commit and its protected-file baseline adjustment,
then run the existing Pages workflow. No stored dataset or Gateway migration is
needed. Existing forecast cache files must not be deleted during rollback.
