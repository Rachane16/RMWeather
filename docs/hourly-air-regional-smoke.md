# Hourly Air4Thai and regional smoke

Air4Thai's default surface uses the newest valid real type=hr observation frame, at most three hours old. Completed LCS PSU CALLAB hours are joined only when interval ends match that reporting timestamp; duplicate/colocated sites are excluded. The 24-hour switch is off initially. Switching it on selects official AQILast 24h PM2.5 means, never a relabeled hourly value. Current-location ET remains independent. ET covers unavailable station areas with explicit source labeling.

The former lower-map Air4Thai/station visibility pill is hidden on handheld web and RMWeatherAndroid layouts; station visibility remains accessible from the air-quality tools. Desktop retains its existing station control.

Smoke coverage is described from actual published manifest bounds, not a hard-coded claim. The upstream regional expansion is tested independently across [90,-12,142,26] (including all Thailand, Malaysia and Indonesia) with native GFS0.25 U/V/HPBL, real GFAS daily PM2.5 flux, and real FIRMS detections. No concentration is extrapolated from the old smaller-domain contours, no emissions are inferred from detection counts, and no future GFAS source persistence is introduced. New coverage will appear only after the full real-data engine/raster/mass/geometry gates succeed and its complete immutable run is mirrored. Representative trajectories remain display-limited; every eligible input source is integrated separately.

Local RMWeather verification: 146 JavaScript tests and 89 Python tests passed. Default-off 24h switch, hourly separation, handheld pill removal and manifest-derived coverage were checked. The scientific engine preview is separately required before regional smoke publication.
