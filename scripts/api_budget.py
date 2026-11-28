"""Shared durable reservation client. Never treats HTTP batches as single calls."""
import datetime as dt
import json
import math
import os
import time
import urllib.error
import urllib.parse
import urllib.request
import ssl

ORIGIN = 'https://rmweather-development-access.rachane-16.chatgpt.site'
AGENT = 'Mozilla/5.0 (compatible; RMWeather/1.0; +https://rachane16.github.io/RMWeather/)'


class BudgetDeferred(RuntimeError):
    pass


def ssl_context():
    context = ssl.create_default_context()
    try:
        import certifi
        context.load_verify_locations(cafile=certifi.where())
    except ImportError:
        pass
    return context


def usage(config=None):
    config = config or os.environ
    token = config.get('LAB_UPLOAD_TOKEN') or config.get('DEVELOPMENT_UPLOAD_TOKEN')
    if not token:
        return None
    request = urllib.request.Request(config.get('DEVELOPMENT_ACCESS_URL', ORIGIN).rstrip('/')+'/admin/budget', headers={'Authorization': 'Bearer '+token, 'User-Agent': AGENT})
    with urllib.request.urlopen(request, timeout=30, context=ssl_context()) as response:
        return json.load(response)


def weighted_calls(url):
    q = urllib.parse.parse_qs(urllib.parse.urlsplit(url).query)
    locations = len(q.get('latitude', [''])[0].split(','))
    variables = sum(len(q.get(k, [''])[0].split(',')) for k in ('hourly', 'daily', 'current') if q.get(k))
    models = len(q.get('models', ['best_match'])[0].split(','))
    if 'ensemble-api.open-meteo.com' in urllib.parse.urlsplit(url).netloc and any('ensemble_mean' not in model for model in q.get('models', [''])[0].split(',')):
        raise BudgetDeferred('Individual ensemble-member weighting is not configured')
    if q.get('start_hour') and q.get('end_hour'):
        hours = (dt.datetime.fromisoformat(q['end_hour'][0])-dt.datetime.fromisoformat(q['start_hour'][0])).total_seconds()/3600+1
        days = hours/24
    else:
        days = float(q.get('forecast_days', [7])[0])
    # Ensemble MEAN and officially derived probability are summary variables;
    # fetching individual members would need a separate ensemble weight.
    return math.ceil(locations*models*max(1, variables/10)*max(1, days/14))


def reserve(url, config=None, opener=urllib.request.urlopen, sleep=time.sleep):
    config = config or os.environ
    token = config.get('LAB_UPLOAD_TOKEN') or config.get('DEVELOPMENT_UPLOAD_TOKEN')
    if not token:
        raise BudgetDeferred('Durable budget credentials not configured; retain cache')
    data = json.dumps({'calls': weighted_calls(url)}).encode()
    request = urllib.request.Request(config.get('DEVELOPMENT_ACCESS_URL', ORIGIN).rstrip('/')+'/admin/budget', data=data,
                                     headers={'Authorization': 'Bearer '+token, 'Content-Type': 'application/json', 'User-Agent': AGENT})
    for attempt in range(3):
        try:
            with opener(request, timeout=30, context=ssl_context()) as response:
                value = json.load(response)
            if not value.get('ok'):
                raise BudgetDeferred('Budget reservation not confirmed')
            return value
        except urllib.error.HTTPError as error:
            if error.code == 429:
                # A rate-window rejection can be retried; daily/monthly cap
                # rejections defer instead of sleeping through a workflow.
                value = json.loads(error.read(8192))
                if value.get('error') == 'Rate limited' and attempt < 2:
                    sleep(65)
                    continue
                raise BudgetDeferred('Budget/rate limit deferred; retain last-known-good') from None
            if error.code == 409 and attempt < 2:
                sleep(2**attempt)
                continue
            raise BudgetDeferred('Budget service unavailable; retain last-known-good') from None
    raise BudgetDeferred('Budget reservation failed')
