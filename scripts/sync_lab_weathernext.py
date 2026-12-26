"""Read a bounded WeatherNext 3 forecast and send it to protected LAB storage."""

import argparse
from datetime import datetime, timezone
import json
import os
import urllib.error
import urllib.request

HOUR = 3600
LEAD_HOURS = 24
FRAME_COUNT = LEAD_HOURS + 1
MODEL = "weathernext_3_0_0_0p1deg"
ASSET = "projects/gcp-public-data-weathernext/assets/" + MODEL
BAND = "total_precipitation_1hr_mean"
GRID = dict(nx=56, ny=51, west=97.5, east=103, south=5.5, north=10.5, dx=0.1, dy=0.1)
GATEWAY = "https://rmweather-development-access.rachane-16.chatgpt.site"
UPLOAD = GATEWAY + "/lab/admin/weathernext"
LIMIT = 1024 * 1024
MISSING = -9999
USER_AGENT = "Mozilla/5.0 (compatible; RMWeather/1.0; +https://rachane16.github.io/RMWeather/)"


class NoRedirect(urllib.request.HTTPRedirectHandler):
    def redirect_request(self, request, fp, code, message, headers, url):
        return None


def request_json(url, headers, payload=None):
    body = None if payload is None else json.dumps(payload, separators=(",", ":"), allow_nan=False).encode()
    if body is not None and len(body) > LIMIT:
        raise ValueError("Private payload exceeds its size limit")
    request = urllib.request.Request(url, data=body, headers={
        **headers, "User-Agent": USER_AGENT, "Accept": "application/json",
        **({"Content-Type": "application/json"} if body else {}),
    })
    with urllib.request.build_opener(NoRedirect).open(request, timeout=30) as response:
        raw = response.read(LIMIT + 1)
    if len(raw) > LIMIT:
        raise ValueError("API response exceeds its size limit")
    return json.loads(raw)


def select_run(rows, beginning):
    """Return only runs with every valid hour, avoiding broken/mixed runs."""
    hours = range(beginning + HOUR, beginning + (FRAME_COUNT + 1) * HOUR, HOUR)
    runs = {}
    for name, start, valid_ms in rows:
        if not isinstance(name, str) or not name or "/" in name:
            raise ValueError("Invalid Earth Engine image index")
        origin = int(datetime.fromisoformat(start).timestamp())
        valid = valid_ms // 1000
        if origin % HOUR or not beginning - 24 * HOUR <= origin <= beginning or valid not in hours:
            continue
        if not 0 < valid - origin <= 360 * HOUR:
            continue
        frames = runs.setdefault(origin, {})
        # A duplicate valid time makes the whole candidate ambiguous.
        frames[valid] = name if valid not in frames else None
    for origin in sorted(runs, reverse=True):
        frames = runs[origin]
        if all(frames.get(valid) for valid in hours):
            return origin, [(valid, frames[valid]) for valid in hours]
    return None


def utc_hour(epoch):
    return datetime.fromtimestamp(epoch, tz=timezone.utc).isoformat(timespec="seconds").replace("+00:00", "Z")


def read_metadata(ee, beginning):
    collection = ee.ImageCollection(ASSET).filterDate(
        ee.Date((beginning + HOUR) * 1000),
        ee.Date((beginning + (FRAME_COUNT + 1) * HOUR) * 1000),
    )
    # Legacy runs valid in this window also exist. Bound their init times before
    # asking for the three fields, and limit requests to the configured window.
    collection = collection.filter(ee.Filter.And(
        ee.Filter.gte("start_time", utc_hour(beginning - 24 * HOUR)),
        ee.Filter.lte("start_time", utc_hour(beginning)),
    )).limit(25 * FRAME_COUNT + 1)
    return collection.reduceColumns(ee.Reducer.toList(3), [
        "system:index", "start_time", "system:time_start",
    ]).get("list").getInfo()


def forecast(ee, np, run, times_and_images, collected_at):
    names = [f"rain_{index}" for index in range(FRAME_COUNT)]
    images = [
        ee.Image(ASSET + "/" + asset).select(BAND).toFloat().unmask(MISSING).rename(name)
        for (_, asset), name in zip(times_and_images, names, strict=True)
    ]
    pixels = ee.data.computePixels({
        "expression": ee.Image.cat(*images),
        "fileFormat": "NUMPY_NDARRAY",
        "bandIds": names,
        "workloadTag": "rmweather-lab-weathernext",
        "grid": {
            "dimensions": {"width": GRID["nx"], "height": GRID["ny"]},
            "crsCode": "EPSG:4326",
            "affineTransform": {
                "scaleX": GRID["dx"], "scaleY": -GRID["dy"], "shearX": 0, "shearY": 0,
                "translateX": GRID["west"] - GRID["dx"] / 2,
                "translateY": GRID["north"] + GRID["dy"] / 2,
            },
        },
    })
    if pixels.shape != (GRID["ny"], GRID["nx"]) or pixels.dtype.names != tuple(names):
        raise ValueError("Earth Engine grid or bands do not match the request")
    frames = []
    for (valid, _), name in zip(times_and_images, names, strict=True):
        metres = pixels[name].reshape(-1)
        present = metres != MISSING
        if not present.any() or not np.all(np.isfinite(metres[present]) & (metres[present] >= 0)):
            raise ValueError("Earth Engine returned incomplete or invalid precipitation")
        rain = [round(float(value) * 1000, 3) if finite else None
                for value, finite in zip(metres, present, strict=True)]
        frames.append({"time": valid, "start": valid - HOUR, "rain": rain})
    return {
        "model_id": MODEL, "model_run_at": run, "collected_at": collected_at,
        "forecast_window_start": frames[0]["start"], "forecast_window_end": frames[-1]["time"],
        "grid": GRID, "frames": frames,
    }


def run(operation):
    import ee
    import numpy as np

    token = os.environ.get("LAB_UPLOAD_TOKEN")
    if not token:
        raise ValueError("LAB_UPLOAD_TOKEN is required")
    headers = {"Authorization": "Bearer " + token}
    destination = request_json(UPLOAD, headers)
    if destination.get("protocol") != "weathernext-v1":
        raise ValueError("Protected WeatherNext storage has not been deployed")

    now = int(datetime.now(timezone.utc).timestamp())
    beginning = now // HOUR * HOUR
    current = destination.get("current") or {}
    if operation == "update" and current.get("forecast_window_start", 0) >= beginning:
        print("This valid hour already has a verified snapshot; Earth Engine was skipped.")
        return
    ee.Initialize(project=os.environ["WEATHERNEXT_PROJECT"])
    ee.data.setMaxRetries(0)
    ee.data.setDeadline(90000)
    candidate = select_run(read_metadata(ee, beginning), beginning)
    if candidate is None:
        print("No complete WeatherNext run covers the requested window; retaining the previous snapshot.")
        if operation == "readiness":
            raise ValueError("No suitable model run was found")
        return
    if operation == "readiness":
        print("Protected storage and Earth Engine collection are accessible. No grids were downloaded.")
        return
    origin, times_and_images = candidate
    value = forecast(ee, np, origin, times_and_images, now)
    result = request_json(UPLOAD, headers, value)
    if result.get("model_run_at") != origin or result.get("forecast_window_start") != beginning:
        raise ValueError("Protected storage did not confirm the new snapshot")
    print(f"Stored {FRAME_COUNT} valid hours privately. Run: {origin}; window start: {beginning} (UTC epoch).")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("operation", choices=("readiness", "update"))
    try:
        run(parser.parse_args().operation)
    except urllib.error.HTTPError as error:
        raise SystemExit(f"Protected gateway HTTP {error.code}; check route and uploader access") from None
    except (KeyError, ValueError) as error:
        # Only fixed messages here. Provider exception bodies can contain payloads.
        raise SystemExit(f"WeatherNext configuration or validation failed ({type(error).__name__}).") from None
    except Exception as error:
        raise SystemExit(f"WeatherNext request failed ({type(error).__name__}); verify Earth Engine access and quota.") from None
