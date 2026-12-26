"""Verify the designated DWR Open Data key without publishing the response."""

import os
import urllib.error

from sync_lab_weathernext import request_json

URL = "https://namsai.dwr.go.th/api/public/open/dwr-rain-ews?limit=1"


def main():
    key = os.environ.get("DWR_API_KEY")
    if not key:
        raise SystemExit("Store the issued key in the GitHub Actions secret DWR_API_KEY.")
    try:
        value = request_json(URL, {"X-API-Key": key})
    except urllib.error.HTTPError as error:
        explanations = {401: "check the API key", 403: "check dataset access", 429: "check the DWR quota"}
        raise SystemExit(f"DWR HTTP {error.code}; {explanations.get(error.code, 'check service availability')}.") from None
    except (ValueError, urllib.error.URLError, TimeoutError):
        raise SystemExit("DWR did not return a usable JSON response.") from None
    if not isinstance(value, (dict, list)) or not value:
        raise SystemExit("DWR did not return a usable JSON response.")
    if isinstance(value, dict) and (value.get("success") is False or value.get("error")):
        raise SystemExit("DWR reported an application error.")
    print("DWR accepted the key and returned JSON for the EWS rainfall request.")


if __name__ == "__main__":
    main()
