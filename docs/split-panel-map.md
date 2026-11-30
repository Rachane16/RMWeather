# Split Panel Map

Entry: **ชั้นข้อมูล → ฝนและลม → Split Panel Map**.

The left map overlays observed RainViewer radar (the existing TMD colour conversion)
and RMWeather's existing NOAA GFS 10 m wind snapshot. The right panel contains two
official Windy embeds: observed radar above, ECMWF forecast wind below. Forecast
wind is not an observation at the radar timestamp. Each provider retains its own
time and playback controls; the left player controls RainViewer only.

The initial cameras use the main map's centre and scale. Pan each map independently;
**เทียบตำแหน่งจากซ้าย** sends the left centre/scale to both Windy embeds. Embedded
Windy cameras cannot be read back or synchronized continuously across origins.
Desktop defaults to columns, mobile to a scrollable stack; the layout button switches
between them. The column divider is draggable and supports Left/Right/Home keys.

## Scope and lifecycle

- Baseline before this feature: `5e31a2670c2b6ee3b42906ebd9f796c56704c0d2`.
- Only two asset references were added to `index.html`. The corresponding protected
  index blob is explicitly recorded in `tests/public-baseline.json`; all other
  protected Public/LAB files retain their existing hashes.
- No pipeline, provider API configuration, Gateway, authentication, dataset,
  LAB, Android native source, workflow, or existing map layout was changed.
- Maps/embeds start only when opened. The comparison copies shared radar frames
  and reuses the existing wind dataset. If radar metadata is absent it reads the
  public RainViewer metadata endpoint; no Open-Meteo request is added.
- Closing destroys the isolated map/wind animator, aborts pending JSON requests,
  removes iframe URLs, stops playback and restores the main wind/playback state.
  Browser backgrounding pauses comparison playback. Source failures stay local.
- Opening two Windy maps adds client-side map/tile traffic. This uses official
  embeds, not the paid Windy Map Forecast API; no new key, hosting or cloud service.
- Android's existing remote WebView receives the website feature. No APK version
  bump or signed release is needed for this frontend-only change. Actual Android
  device verification remains separate from the responsive browser check.

## Validation

- Node tests: 92 passed, including observed-frame selection, untrusted host rejection,
  source-copy isolation and shared Windy camera/product configuration.
- Python tests: 43 passed, including existing Public/LAB protection checks.
- Chrome desktop: all three maps rendered; RainViewer playback, position command,
  close cleanup and reopen checked.
- Chrome 390 × 844: stack and column layouts checked with no horizontal overflow.
  The local cached GFS snapshot was old and was labelled as such; the source was
  not refreshed for this UI test.

## Publication and rollback

Publish with the existing Pages workflow and its full check job. A `[skip ci]`
commit followed by explicit `pages.yml` workflow dispatch avoids an unnecessary
native APK build while retaining website CI validation. No workflow changes.

To roll back, revert this feature commit (including the index baseline adjustment)
and republish using the existing Pages workflow. The new assets can be removed
together; no dataset/storage migration or Gateway rollback is required.

References: [Windy embed configurator](https://embed.windy.com/config/map),
[Windy Map Forecast API pricing](https://api.windy.com/map-forecast/pricing).
