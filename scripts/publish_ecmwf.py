"""Publish the authorised ECMWF forecast from a verified LAB snapshot."""

import json
from pathlib import Path
from tempfile import TemporaryDirectory

try:
    from .lab_storage import transfer
    from .sync_lab_forecast import validate
except ImportError:
    from lab_storage import transfer
    from sync_lab_forecast import validate

ROOT = Path(__file__).resolve().parents[1]
OUTPUT = ROOT / "data/live/ecmwf-ifs-72h.json"
FIELDS = (
    "schema_version", "model_id", "grid", "requested_coordinates", "returned_grid_coordinates",
    "model_run_at", "collected_at", "forecast_window_start", "forecast_window_end",
    "forecast_horizon", "forecast_frames", "interval_hours", "rain_unit", "rain_statistic",
)


def public_forecast(snapshot):
    validate(snapshot)
    if snapshot.get("provenance") != "provider-response" or snapshot.get("license") != "CC BY 4.0":
        raise ValueError("Only attributed real ECMWF forecasts can be published")
    probability = snapshot["probability_definition"]
    return {
        **{key: snapshot[key] for key in FIELDS},
        "scope": "public",
        "name": "ECMWF Forecast",
        "source": "https://open-meteo.com/en/docs/ecmwf-api",
        "license": "CC BY 4.0",
        "probability_definition": {key: probability[key] for key in (
            "source_resolution_degrees", "threshold_mm", "interval_hours",
        )},
        "frames": [{key: frame[key] for key in ("start", "time", "rain", "probability")}
                   for frame in snapshot["frames"]],
    }


def main(output=OUTPUT):
    with TemporaryDirectory(prefix="rmweather-ecmwf-") as folder:
        if not transfer(Path(folder), restore=True):
            raise ValueError("No verified ECMWF snapshot is available")
        snapshot = json.loads((Path(folder) / "forecast/ecmwf_ifs.json").read_text(encoding="utf-8"))
        data = public_forecast(snapshot)
    output.parent.mkdir(parents=True, exist_ok=True)
    pending = output.with_suffix(".tmp")
    pending.write_text(json.dumps(data, separators=(",", ":"), allow_nan=False), encoding="utf-8")
    pending.replace(output)
    print(f"Prepared 72 hourly ECMWF frames. Collected at {data['collected_at']} UTC epoch.")


if __name__ == "__main__":
    main()
