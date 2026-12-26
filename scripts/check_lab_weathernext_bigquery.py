"""Estimate one bounded WeatherNext query. A paid-project trial is explicit."""

import argparse
import csv
from datetime import datetime, timedelta, timezone
import math
from pathlib import Path
import re
from tempfile import NamedTemporaryFile

MODEL = "weathernext_3_0_0_0p1deg"
# Allow for the curvature of the geodesic polygon edges used for cluster
# pruning. The coordinate predicates below keep precisely the requested cells.
REGION = "POLYGON((97.47 5.47,103.03 5.47,103.03 10.53,97.47 10.53,97.47 5.47))"
GIB = 1024 ** 3
CEILING = GIB
SIZE = 56 * 51 * 25
ROOT = Path(__file__).resolve().parents[1]
PRIVATE = ROOT / "data/lab-cache"


def query_for(dataset):
    if not re.fullmatch(r"[a-z][a-z0-9-]{4,28}[a-z0-9]\.[A-Za-z_][A-Za-z0-9_]{0,1023}", dataset):
        raise ValueError("Use the linked BigQuery dataset identifier PROJECT_ID.DATASET_ID")
    # Validate the table identifier and use query parameters for values.
    return f"""
SELECT
  t.init_time,
  f.time AS valid_time,
  ROUND(ST_X(t.geography), 5) AS longitude,
  ROUND(ST_Y(t.geography), 5) AS latitude,
  ROUND(f.total_precipitation_1hr_mean * 1000, 3) AS precipitation_mm
FROM `{dataset}.{MODEL}` AS t, UNNEST(t.forecast) AS f
WHERE t.init_time = @init_time
  AND ST_INTERSECTS(t.geography, ST_GEOGFROMTEXT(@region))
  AND ST_X(t.geography) BETWEEN 97.49999 AND 103.00001
  AND ST_Y(t.geography) BETWEEN 5.49999 AND 10.50001
  AND f.time >= @start_hour AND f.time <= @end_hour
ORDER BY valid_time, latitude DESC, longitude
"""


def choose_hours(now):
    current = now.replace(minute=0, second=0, microsecond=0)
    init = current - timedelta(hours=9)
    if init.hour % 6 == 0:
        init -= timedelta(hours=1)
    return init, current + timedelta(hours=1), current + timedelta(hours=25)


def private_csv(results, start, end):
    PRIVATE.mkdir(exist_ok=True, parents=True)
    output = PRIVATE / "weathernext-bigquery.csv"
    seen = set()
    with NamedTemporaryFile(mode="w", encoding="utf-8", newline="", dir=PRIVATE, delete=False) as pending:
        scratch = Path(pending.name)
        writer = csv.writer(pending)
        writer.writerow(("model_id", "init_time", "valid_time", "longitude", "latitude", "precipitation_mm"))
        try:
            for row in results:
                time, longitude, latitude = row.valid_time, row.longitude, row.latitude
                key = (time, longitude, latitude)
                if (
                    not start <= time <= end or (time - start).total_seconds() % 3600
                    or not 97.49999 <= longitude <= 103.00001 or not 5.49999 <= latitude <= 10.50001
                    or abs(longitude * 10 - round(longitude * 10)) > 1e-4
                    or abs(latitude * 10 - round(latitude * 10)) > 1e-4 or key in seen
                ):
                    raise ValueError("Unexpected or duplicate WeatherNext forecast cell")
                if row.precipitation_mm is not None and (
                    not math.isfinite(row.precipitation_mm) or row.precipitation_mm < 0
                ):
                    raise ValueError("Invalid WeatherNext precipitation")
                seen.add(key)
                writer.writerow((MODEL, row.init_time.isoformat(), time.isoformat(), longitude, latitude,
                                 row.precipitation_mm))
            if len(seen) != SIZE:
                raise ValueError(f"Expected a complete pilot grid with {SIZE} rows, received {len(seen)}")
            pending.close()
            scratch.replace(output)
        finally:
            pending.close()
            scratch.unlink(missing_ok=True)
    return output


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--project", required=True, help="Google Cloud project that will submit query jobs")
    parser.add_argument("--dataset", required=True, help="Subscribed WeatherNext PROJECT_ID.DATASET_ID")
    parser.add_argument("--location", required=True, help="Location of the linked BigQuery dataset")
    parser.add_argument("--trial", action="store_true", help="Run one query only after a successful dry run")
    parser.add_argument("--free-remaining-bytes", type=int, help="Verified remaining on-demand free query allowance")
    args = parser.parse_args()
    if args.trial and (args.free_remaining_bytes is None or args.free_remaining_bytes <= 0):
        parser.error("A trial needs the verified remaining free bytes of the billing account")

    from google.cloud import bigquery

    sql = query_for(args.dataset)
    init, start, end = choose_hours(datetime.now(timezone.utc))
    client = bigquery.Client(project=args.project, location=args.location)
    parameters = [
        bigquery.ScalarQueryParameter("init_time", "TIMESTAMP", init),
        bigquery.ScalarQueryParameter("start_hour", "TIMESTAMP", start),
        bigquery.ScalarQueryParameter("end_hour", "TIMESTAMP", end),
        bigquery.ScalarQueryParameter("region", "STRING", REGION),
    ]
    estimate = client.query(sql, job_config=bigquery.QueryJobConfig(
        dry_run=True, use_query_cache=False, query_parameters=parameters,
    )).total_bytes_processed
    if estimate is None:
        raise SystemExit("BigQuery did not report a byte estimate; no data query has run.")
    print(f"BigQuery estimates {estimate:,} bytes for {init.isoformat()}; no data query has run.")
    if not args.trial:
        return
    limit = min(CEILING, args.free_remaining_bytes)
    if estimate <= 0 or estimate > limit or limit < 10 * 1024 ** 2:
        raise SystemExit(f"Trial skipped. Estimate must be positive and within the {limit:,}-byte cap.")
    result = client.query(sql, job_config=bigquery.QueryJobConfig(
        maximum_bytes_billed=limit, use_query_cache=True, query_parameters=parameters,
    )).result(page_size=10000)
    print(f"Private forecast ready for Dev Beta CSV import at {private_csv(result, start, end)}")


if __name__ == "__main__":
    main()
