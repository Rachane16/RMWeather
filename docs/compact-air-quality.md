# Compact air-quality release

The public quality catalogue has two IDW products, ET hourly and Air4Thai's latest reported 24-hour PM2.5 mean. Air4Thai is the category default; the independent ET near-you card stays the default location reading. Remove the surface-mode and badge switches. Do not mix one-hour LCS observations into 24-hour official means. LCS station markers and measurement details remain available. Where current official stations are insufficient, the existing explicitly labeled ET fallback remains.

Overview no longer activates Songkhla water. FIRMS dot radius is reduced by one pixel. On handheld layouts only (narrow viewport, Android/iOS, or RMWeatherAndroid app), station dot radius is reduced one pixel, and badges are smaller. Desktop station sizes and full inspection details remain.

Handheld catalogue groups are ordered: rain/wind, air quality, forecast models, radar, Songkhla cameras/stations, national data. Weather/layers opens this combined catalogue without changing the current selection. Air/model launchers apply their defaults and close controls; right-side toolbar selectors remain available. Desktop catalogue filtering/order and launcher behavior stay unchanged.

The handheld Air4Thai station control is reparented beside the fixed legend, at the lower left just above the legend. The legend's existing positioning formula is preserved; a separate height variable positions only the station control. Handheld IDW popups are centered and show product, estimate, concentration illustration and observation time. Coordinates, neighbour count, averaging interval, nearest measured station and caveats are in a closed native disclosure. The popup has one instance, bounded height and internal scrolling when expanded.

Validation: 144 JavaScript tests, 89 Python tests. Responsive policy tests include Android/app landscape and desktop; tests cover disclosure containment, group ordering, retired switch removal, marker sizes and overview water removal. Production verification follows Pages publication.
