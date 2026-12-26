// Mount in the existing LAB Worker, using its existing viewer/uploader checks.
const objectKey = 'lab/live/weathernext_3.json';
const dataPath = '/lab/data/forecast/weathernext_3.json';
const adminPath = '/lab/admin/weathernext';
const allowedOrigin = 'https://rachane16.github.io';
const limit = 1024 * 1024;
const hour = 3600;

function headers(request) {
  const result = {'Cache-Control':'private, no-store', 'Content-Type':'application/json; charset=utf-8',
    'X-Content-Type-Options':'nosniff', 'Vary':'Origin'};
  if (request.headers.get('Origin') === allowedOrigin) {
    result['Access-Control-Allow-Origin'] = allowedOrigin;
    result['Access-Control-Allow-Headers'] = 'Authorization, Content-Type';
    result['Access-Control-Allow-Methods'] = 'GET, OPTIONS';
  }
  return result;
}

function metadata(value) {
  return {model_run_at:value.model_run_at, forecast_window_start:value.forecast_window_start,
    forecast_window_end:value.forecast_window_end};
}

function validate(value, now) {
  const {model_id, model_run_at: run, collected_at: collected, grid, frames,
    forecast_window_start: first, forecast_window_end: end} = value ?? {};
  const validGrid = {nx:56, ny:51, west:97.5, east:103, south:5.5, north:10.5, dx:0.1, dy:0.1};
  if (model_id !== 'weathernext_3_0_0_0p1deg' ||
      ![run, collected, first, end].every(Number.isSafeInteger) ||
      run % hour || first % hour || run > first || run < first - 24 * hour ||
      Math.abs(collected - now) > 600 || Math.floor(collected / hour) * hour !== first ||
      end !== first + 25 * hour || !grid ||
      !Object.entries(validGrid).every(([key, amount]) => grid[key] === amount) ||
      !Array.isArray(frames) || frames.length !== 25) return false;
  return frames.every((frame, index) => frame?.start === first + index * hour &&
    frame.time === frame.start + hour && Array.isArray(frame.rain) &&
    frame.rain.length === validGrid.nx * validGrid.ny && frame.rain.some(Number.isFinite) &&
    frame.rain.every(amount => amount === null || (Number.isFinite(amount) && amount >= 0)));
}

async function boundedBody(request) {
  if (!request.body || Number(request.headers.get('Content-Length')) > limit) return null;
  const reader = request.body.getReader();
  const decoder = new TextDecoder('utf-8', {fatal:true});
  let text = '', size = 0;
  for (;;) {
    const {done, value} = await reader.read();
    if (done) return text + decoder.decode();
    size += value.byteLength;
    if (size > limit) {
      await reader.cancel();
      return null;
    }
    text += decoder.decode(value, {stream:true});
  }
}

export async function handleWeatherNext(request, {bucket, isViewer, isUploader, now = Date.now}) {
  const url = new URL(request.url);
  if (url.pathname !== dataPath && url.pathname !== adminPath) return null;
  const responseHeaders = headers(request);
  const respond = (status, value) => new Response(JSON.stringify(value), {status, headers:responseHeaders});
  const dataRoute = url.pathname === dataPath;
  if (dataRoute && request.method === 'OPTIONS') return new Response(null, {status:204, headers:responseHeaders});
  if (url.search || !['GET', ...(dataRoute ? [] : ['POST'])].includes(request.method)) {
    return respond(405, {error:'Method not allowed'});
  }
  const allowed = await (dataRoute ? isViewer(request) : isUploader(request));
  if (!allowed) return respond(401, {error:'LAB authorization required'});
  if (!bucket) return respond(503, {error:'Protected storage unavailable'});

  if (request.method === 'GET') {
    if (!dataRoute) {
      const object = await bucket.head(objectKey);
      const previous = object ? JSON.parse(object.customMetadata.summary) : null;
      return respond(200, {protocol:'weathernext-v1', current:previous});
    }
    const object = await bucket.get(objectKey);
    return object ? new Response(object.body, {headers:responseHeaders})
      : respond(404, {error:'No WeatherNext snapshot yet'});
  }

  let raw, value;
  try {
    raw = await boundedBody(request);
    if (raw === null) return respond(413, {error:'Payload exceeds limit'});
    value = JSON.parse(raw);
  } catch {
    return respond(400, {error:'Invalid JSON'});
  }
  if (!validate(value, Math.floor(now() / 1000))) return respond(422, {error:'Invalid forecast snapshot'});
  const summary = metadata(value);
  const previous = await bucket.head(objectKey);
  if (previous) {
    const current = JSON.parse(previous.customMetadata.summary);
    if (summary.forecast_window_start <= current.forecast_window_start ||
        summary.model_run_at < current.model_run_at) {
      return respond(409, {error:'A current or newer snapshot is already stored'});
    }
  }
  const stored = await bucket.put(objectKey, raw, {
    onlyIf: previous ? {etagMatches:previous.etag} : {etagDoesNotMatch:'*'},
    customMetadata:{summary:JSON.stringify(summary)}
  });
  return stored ? respond(201, summary) : respond(409, {error:'Snapshot was updated concurrently'});
}
