# RMWeather LAB

The current LAB uses the existing private Open-Meteo/authentication/storage/map
architecture, simplified to **ECMWF IFS only**: 440 sampling points over
97.5–103E, 5.5–10.5N, **72 hourly precipitation intervals** and three layers:
rain rate, accumulation, and provider-derived ECMWF ENS probability.

Current deployment, real-data evidence, budget, schedule and rollback:
[Online LAB report](lab-online-status.md).

The existing online LAB uses a validated real Open-Meteo forecast. Manual
integration and authenticated browser checks passed before enabling the existing
LAB workflow at 08:31/20:31 UTC (15:31/03:31 Bangkok). Each run reserves the full
440 weighted calls atomically and protects future Public capacity. Downloads
skip when budget is insufficient; the monthly cap stays 255,000.

Production login credentials and Public behaviour have not changed. Synthetic
fixtures are for tests/local preview only and were never uploaded online.

The former four-model LAB, comparison/verification/wind tools and GRIB2 V2 work
are preserved in the **local** `archive/lab-v2-grib2` branch of each repository.
They are not active interfaces or source pipelines in this branch. No archive
branch was pushed. The existing gateway was updated; no new cloud resources,
hosting, billing, subscriptions or credits were added.

The legacy remote LAB workflow was disabled before migration, then replaced
with the approved manual/scheduled single-model workflow. Public workflows
remain unchanged. The historical local checkpoint is retained in
[the offline report](lab-simplified-status.md).
