# LCS PSU CALLAB hourly integration and station labels

Verified 22 December 2026 against the public AirThai chart implementation and live APIs. `charts.device_charts` requests `/api/v1/sensors/data/hourly/devices` using the database object ID, not the printed physical device ID. The chart's hourly tooltip describes its timestamp as the beginning of an hour. The last non-hour-aligned entry is a live reading, not a completed hour. Only exact-hour bins whose end is already in the past are accepted. All 11 current sensors returned completed-hour PM2.5, PM10, temperature and humidity records during the real refresh, with zero warnings.

The station map keeps Air4Thai primary, preferring a recent real hourly Air4Thai frame and adding LCS PSU CALLAB completed-hour bins whose end exactly matches that frame's reporting timestamp. This is reporting-time alignment, not proof of identical instrumentation or calibration. No nearest-time borrowing across hours, no 24h values inserted into hourly fields, no repeated IDs and no double weighting within 100 m. If hourly Air4Thai is unavailable, fresh official 24h AQILast observations remain primary. Missing spatial station coverage or expired observations use existing hourly ET where available. Both absent means NoData.

Official station markers/popups retain their clearly labeled source 24h mean. LCS markers show latest source sensor values; other metrics are explicitly labeled with their completed-hour interval. These may differ from the hourly IDW. Sensor illustrations describe concentration, not official 24h AQI. Missing metrics show a dash, not a fabricated zero.

All station dots stay separate, with stale readings gray. An independent layer of clickable numeric pills is filtered in screen pixels after moveend and zoomend: descending PM2.5 priority, deterministic ID tie break, eight-pixel separation between collision boxes. No clustering. Disable numeric labels in the air-quality controls to restore dots alone. Nearest actual measured station, its distance, time and averaging period are included in map IDW inspection.

Source website: https://airthai.in.th/th/
Public chart code: https://airthai.in.th/static/brython/charts.brython.js
Public completed-hour API: https://things.airthai.in.th/api/v1/sensors/data/hourly/devices

Local verification: JavaScript 141 tests and Python 89 tests passed. Tests cover completed-hour filtering, extra variables, matching reporting times, duplicate and colocated exclusion, distance/freshness, priority, collision and zoom-dependent visibility. Source refresh returned 11 sensors with hourly records and all four requested quantities.
