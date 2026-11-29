# RMWeather LAB

The current LAB uses the existing private Open-Meteo/authentication/storage/map
architecture, simplified to **ECMWF IFS only**: 440 sampling points over
97.5–103E, 5.5–10.5N, **72 hourly precipitation intervals** and three layers:
rain rate, accumulation, and provider-derived ECMWF ENS probability.

Full configuration, verified limits, Local Preview, tests, archive/rollback and
pending approvals: [Simplified LAB status](lab-simplified-status.md).

All source downloads, cloud transfers and scheduled updates remain disabled.
The local preview uses explicitly labelled synthetic fixtures. Production login
credentials and Public behaviour have not changed. Do not use local fixture
credentials in Production.

The former four-model LAB, comparison/verification/wind tools and GRIB2 V2 work
are preserved in the **local** `archive/lab-v2-grib2` branch of each repository.
They are not active interfaces or source pipelines in this branch. No archive
branch was pushed and no cloud resources were created or changed.

Existing Remote LAB schedules have not been disabled by these local edits;
inspect/disable them only with the owner's separate authorization. Public
workflows must remain untouched.
