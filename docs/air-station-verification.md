# Station surface verification — 22 December 2026

Air4Thai remained live during inspection: 181 official stations; the source supplied observations through 15:00 Asia/Bangkok. The reported blank surface was not reproduced on the current live site. The implementation did depend on the ET bundle for its display mask and had no fallback for areas failing its three-neighbour/200 km station criterion. A separate display-only domain now removes that dependency. ET fills only pixels outside adequate station coverage; inspection reports the source used at that location.

- Primary: official Air4Thai AQILast PM25 (24-hour mean, latest per station, maximum age 3 hours).
- Optional: real type=hr Air4Thai PM25, newest single frame with at least 3 stations, maximum age 3 hours. Never combine hours or substitute AQILast values.
- Optional/fallback: existing ET hourly interpolation, unchanged model source.
- Lake AirThai Air4Thai feed: 180 station IDs, all already present in official feed. Geoint stations: 181 IDs, all duplicates. Neither is added as another weighted station.
- Public AirThai device feeds and Geoint sensors: original provider preferred; deduplicate physical device IDs and colocated sensors. Real refresh yielded 11 additional valid fresh sensors. Offline, future, older than 3 hours, invalid-coordinate and negative/missing readings excluded.
- Supplementary sensors are displayed as separately attributed markers. PSU exposes hourly averages but does not give precise averaging interval bounds; Geoint does not specify averaging duration. They are deliberately excluded from the common hourly IDW pending confirmed interval semantics. Thus a combined all-network hourly surface remains unavailable; it must not silently mix 24h, hourly and unspecified averages.
- Existing current-location ET card stays independent.

Public source entry points:
https://airthai.in.th/th/
https://lake.airthai.in.th/th/home_page
https://geoint-insight.com/usecase/v1/?usecase=pm25

Refresh: existing Pages workflow approximately every 5 minutes, subject to Actions scheduling and provider availability. No new paid service or secret.

Local verification: Node 138 tests passed, Python 88 tests passed, three real upstream sync scripts completed with no supplementary-source warnings. Display mask simplified at 0.002 degrees for rendering; area difference 0.0073%, no model values changed. Browser local preview was unreachable from connected browser; production verification follows deployment.
