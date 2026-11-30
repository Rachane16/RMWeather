# Split Panel Map

Entry: **ชั้นข้อมูล → ฝนและลม → Split Panel Map**.

The shared viewport overlays two full-size maps and clips them at a draggable
divider: RainViewer radar (the existing TMD colour conversion) with RMWeather's
existing NOAA GFS 10 m wind on the left, one official Windy radar embed on the
right. The separate Windy ECMWF wind mini-map has been removed at the owner's
request. The two radar sources retain their own timestamps; the player below
controls RainViewer only. GFS wind is a forecast snapshot, not an observation at
the radar timestamp.

Both desktop and mobile open in swipe mode. The maps have the same full viewport
dimensions; moving the divider changes the visible portion without resizing either
map. Pan/zoom gestures anywhere on the map drive the RainViewer reference camera.
After a 300 ms settling delay the Windy embed reloads at that centre and scale.
Windy is hidden while updating so a stale camera is not presented as aligned.
Windy camera/tiles cannot synchronize continuously via the free iframe interface;
this is a visual comparison, not two datasets merged into one map engine.

The reference camera uses integer zoom 2–10, corresponding to Windy tile zoom
3–11 (256 px versus MapLibre's 512 px). Browser checks found that Windy's radar
caps tile zoom at 11 even when passed zoom 12, so higher reference zoom is disabled
to avoid a scale mismatch. No undocumented Windy application API is used.

**แยกแผนที่** restores independent side-by-side maps and enables Windy's own player
and controls. **แถบเลื่อน** returns to the shared viewport and resets Windy to the
reference camera. **เทียบตำแหน่งอีกครั้ง** retries the position load. The divider
supports mouse/touch and Left/Right/Home/End keys, with 5–95% limits to keep its
handle reachable. The two sources' imagery/times and basemap labels can differ.

The time control and TMD colour legend float at the bottom of the map. The compact
clock shows the RainViewer time and previous/play/next buttons; click its heading
to expand the slider, then use the minus button to collapse it. Routine coordinate,
wind timestamp and explanatory paragraphs are omitted from the map UI. Loading
and failure notices remain available, as do stale-data labels when relevant.

## Scope and lifecycle

- Baseline before this feature: `5e31a2670c2b6ee3b42906ebd9f796c56704c0d2`.
- Only two asset references were added to `index.html`. The corresponding protected
  index blob is explicitly recorded in `tests/public-baseline.json`; all other
  protected Public/LAB files retain their existing hashes.
- No pipeline, provider API configuration, Gateway, authentication, dataset,
  Android native source or workflow was changed. The owner's follow-up also
  authorizes a Dev Beta display name/icon and a compact private login dialog,
  plus preserving the desktop clock heading DOM during catalogue pinning so
  pointerdown cannot cancel a click on its timestamp.
- Maps/embeds start only when opened. The comparison copies shared radar frames
  and reuses the existing wind dataset. If radar metadata is absent it reads the
  public RainViewer metadata endpoint; no Open-Meteo request is added.
- Closing destroys the isolated map/wind animator, aborts pending JSON requests,
  removes iframe URLs, stops playback and restores the main wind/playback state.
  Browser backgrounding pauses comparison playback. Source failures stay local.
- Opening one Windy map adds client-side map/tile traffic. This uses an official
  embeds, not the paid Windy Map Forecast API; no new key, hosting or cloud service.
- Android's existing remote WebView receives the website feature. No APK version
  bump or signed release is needed for this frontend-only change. Actual Android
  device verification remains separate from the responsive browser check.

## Validation

- Node tests: 93 passed, including observed-frame selection, untrusted host rejection,
  source-copy isolation, Windy radar camera configuration and divider boundaries.
- Python tests: 43 passed, including existing Public/LAB protection checks.
- Chrome desktop: both maps rendered; shared camera pan/zoom, actual divider drag,
  keyboard divider operation, independent mode, playback, cleanup and reopen checked.
- Chrome 390 × 844: default swipe layout and actual divider drag checked with no
  horizontal overflow; playback and close cleanup passed.
- Follow-up: desktop RainViewer timestamp click opens the existing player;
  comparison clock expands/collapses on desktop/mobile; the Dev Beta login
  dialog is 370 px wide on desktop and retains the existing protected login form.
  The local cached GFS snapshot was old and was labelled as such; the source was
  not refreshed for this UI test.

## Publication and rollback

The owner explicitly authorized website/app publication on 2026-11-30, including
the compact controls, desktop click fix and Dev Beta UI changes.

After authorization, publish with the existing Pages workflow and its full check
job. A `[skip ci]`
commit followed by explicit `pages.yml` workflow dispatch avoids an unnecessary
native APK build while retaining website CI validation. No workflow changes.

To roll back, revert this feature's commits in reverse order back to the baseline
above (including the index/baseline adjustments), then republish using the existing
Pages workflow. Remove the new assets together; no dataset/storage migration or
Gateway rollback is required.

References: [Windy embed configurator](https://embed.windy.com/config/map),
[Windy Map Forecast API pricing](https://api.windy.com/map-forecast/pricing).
