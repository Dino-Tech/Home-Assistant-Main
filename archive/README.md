# Legacy & Reference Code Archive

Nothing here is loaded by the active Home Assistant configuration — these files are preserved purely as a reference for community members who may still use older layouts, popups, or dashboard patterns from earlier versions of this repo.

## Directory Guide

| Archive Folder | Contents | Active Replacement |
| :--- | :--- | :--- |
| [`archive/lovelace/popups/`](./lovelace/popups) | **11 retired/unreferenced popup cards** (`location_popup`, `google_maps`, `ting_sensor_popup`, `lunar_phases`, `weather_detail_popup`, `interactive_radar_popup`, `rainviewer_popup`, `northshore_rss_popup`, `lunch_timer`, `plex_popup`, `test_popup`) | **36 active single-file popups** in [`lovelace/popups/`](../lovelace/popups) (1 file per popup, loaded via `!include_dir_merge_list`) |
| [`archive/lovelace/views/`](./lovelace/views) | **23 retired Lovelace views** (old per-camera views, `floorplan.yaml`, `newmob.yaml`, `tablet.yaml`, `ensuite_kiosk.yaml`, etc.) | **7 active views** in [`lovelace/views/`](../lovelace/views) + 3D Wall-Kiosk suite in [`lovelace/dashboards/test/views/`](../lovelace/dashboards/test/views) |
| [`archive/lovelace/dashboards/test/views/`](./lovelace/dashboards/test/views) | **16 unreferenced experimental/scratch test views** | **13 active views** (6 Wall-Kiosk 3D Twin views `24`–`29` + 7 referenced views) in [`lovelace/dashboards/test/views/`](../lovelace/dashboards/test/views) |
| [`archive/includes/`](./includes) | **5 retired include files** (`browser_mod`, `cover`, `fan`, `history`, `shelly`) no longer referenced by `configuration.yaml` | **22 active includes** in [`includes/`](../includes) |
| [`archive/old_ui-lovelace.yaml`](./old_ui-lovelace.yaml) | Legacy monolithic dashboard config relocated from repo root | Current Neon HUD [`ui-lovelace.yaml`](../ui-lovelace.yaml) |
