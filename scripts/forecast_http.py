"""Bounded Public forecast transport; no credentials and no unmetered retries."""
import json
import subprocess
import tempfile
import time
import urllib.error
import urllib.parse
import urllib.request

try:
    from .api_budget import reserve, ssl_context, ORIGIN
except ImportError:
    from api_budget import reserve, ssl_context, ORIGIN

MAX_BYTES = 15_000_000
HOSTS = {'api.open-meteo.com', 'ensemble-api.open-meteo.com'}
TRANSIENT_CURL = {5, 6, 7, 18, 28, 35, 52, 55, 56}


class ForecastTransportError(RuntimeError):
    pass


def curl_get(url, *, head=False):
    """Use the runner's curl IPv4 route, preserving CA and hostname verification."""
    parsed = urllib.parse.urlsplit(url)
    if parsed.scheme != 'https' or parsed.hostname not in HOSTS or parsed.username or parsed.password:
        raise ValueError('Unexpected forecast endpoint')
    with tempfile.TemporaryFile() as output:
        command = ['curl', '--disable', '--ipv4', '--silent', '--show-error', '--proto', '=https',
                   '--connect-timeout', '10', '--max-time', '35', '--max-filesize', str(MAX_BYTES),
                   '--user-agent', 'RMWeather/1.0 (+https://github.com/Rachane16/RMWeather)',
                   '--output', '-', '--write-out', '%{stderr}HTTP_STATUS:%{http_code}', '--url', url]
        if head:
            command.append('--head')
        try:
            import certifi
            command.extend(['--cacert', certifi.where()])
        except ImportError:
            pass
        try:
            result = subprocess.run(command, stdout=output, stderr=subprocess.PIPE, timeout=40, check=False)
        except (OSError, subprocess.TimeoutExpired) as error:
            raise ForecastTransportError('upstream transport could not execute: '+type(error).__name__) from None
        output.seek(0)
        body = output.read(MAX_BYTES+1)
        if len(body) > MAX_BYTES:
            raise ForecastTransportError('upstream response exceeds size limit')
        stderr = result.stderr.decode('utf-8', errors='replace')
        marker = stderr.rsplit('HTTP_STATUS:', 1)
        status = int(marker[-1][:3]) if len(marker) == 2 and marker[-1][:3].isdigit() else 0
        return result.returncode, status, body


def read_forecast_json(url, *, reserve_call=reserve, sleeper=time.sleep, transport=curl_get):
    for attempt in range(2):
        # A failed/ambiguous reservation must never proceed to the provider.
        # Re-reserve every attempted GET; never refund uncertain network failures.
        try:
            reserve_call(url)
        except Exception as error:
            raise ForecastTransportError('budget service blocked forecast: '+type(error).__name__+' '+str(error)[:90]) from None
        code, status, body = transport(url)
        if code == 0 and status == 200:
            try:
                return json.loads(body)
            except (ValueError, UnicodeError):
                raise ForecastTransportError('upstream returned invalid JSON') from None
        transient = code in TRANSIENT_CURL or status in {429, 500, 502, 503, 504}
        if attempt == 0 and transient:
            print(f'Forecast transport retry: {urllib.parse.urlsplit(url).hostname} curl={code} HTTP={status}', flush=True)
            sleeper(65 if status == 429 else 3)
            continue
        # Certificate failures (curl 51/60/77) are never bypassed or retried.
        reason = ''
        if status >= 400:
            try:
                reason = str(json.loads(body).get('reason', ''))[:120]
            except (ValueError, AttributeError):
                pass
        raise ForecastTransportError(f'upstream failed: curl={code} HTTP={status} {reason}'.strip())


def diagnose_network():
    """HEAD only, no model queries, tokens, storage mutations or budget POSTs."""
    for host in sorted(HOSTS):
        url = 'https://'+host+'/'
        begin = time.monotonic()
        try:
            request = urllib.request.Request(url, method='HEAD')
            try:
                with urllib.request.urlopen(request, timeout=8, context=ssl_context()) as response:
                    status = response.status
            except urllib.error.HTTPError as error:
                status = error.code  # HTTP errors still prove a verified TLS connection.
            print(f'Network HEAD urllib {host}: HTTP={status} {time.monotonic()-begin:.1f}s', flush=True)
        except Exception as error:
            print(f'Network HEAD urllib {host}: {type(error).__name__} {str(error)[:100]}', flush=True)
        code, status, _ = curl_get(url, head=True)
        print(f'Network HEAD curl IPv4 {host}: curl={code} HTTP={status}', flush=True)
    try:
        request = urllib.request.Request(ORIGIN+'/public/data/health.json', method='HEAD')
        try:
            with urllib.request.urlopen(request, timeout=8, context=ssl_context()) as response:
                status = response.status
        except urllib.error.HTTPError as error:
            status = error.code
        print(f'Network HEAD budget origin: HTTP={status}', flush=True)
    except Exception as error:
        print(f'Network budget origin read: {type(error).__name__} {str(error)[:100]}', flush=True)
