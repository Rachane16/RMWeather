"""Prepare a small display snapshot of DWR's public situation dashboard."""

from datetime import datetime, timezone
import json
from pathlib import Path
import sys

from sync_lab_weathernext import request_json

SOURCE = "https://namsai.dwr.go.th/api/public/"
OUTPUT = Path(__file__).resolve().parents[1] / "data/live/dwr-lab.json"


def public_snapshot(get=request_json):
    cards = get(SOURCE + "summary-cards", {})["data"]
    stations = get(SOURCE + "stations-table", {})["data"]["rows"]
    cards = [
        {key: row.get(key) for key in ("id", "label", "value", "unit", "sub", "asOf", "note")}
        for row in cards
        if row.get("id") in {"flood_area", "stations_over", "dam_volume"}
        and isinstance(row.get("value"), (int, float))
    ]
    stations = [
        {key: row.get(key) for key in (
            "tele_station_id", "name_th", "province", "amphoe", "river_name", "agency",
            "waterlevel_datetime", "waterlevel_msl", "diff_wl_bank", "situation_level",
        )}
        for row in stations
        if row.get("name_th") and row.get("waterlevel_datetime")
    ][:120]
    if not cards or not stations:
        raise ValueError("Missing DWR summary or station measurements")
    return {"retrievedAt": datetime.now(timezone.utc).isoformat(), "cards": cards, "stations": stations}


def main():
    snapshot = public_snapshot()
    OUTPUT.parent.mkdir(parents=True, exist_ok=True)
    pending = OUTPUT.with_suffix(".tmp")
    pending.write_text(json.dumps(snapshot, separators=(",", ":"), ensure_ascii=False, allow_nan=False), encoding="utf-8")
    pending.replace(OUTPUT)
    print(f"Saved {len(snapshot['cards'])} public water summaries and {len(snapshot['stations'])} station readings.")


if __name__ == "__main__":
    try:
        main()
    except Exception as error:
        sys.exit(f"DWR public update failed ({type(error).__name__}); retaining the existing snapshot.")
