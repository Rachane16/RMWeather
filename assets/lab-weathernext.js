'use strict';

// WeatherNext 3 regional CSV exported with the Dev Beta BigQuery query.
const LabWeatherNext = (() => {
 const columns = ['model_id', 'init_time', 'valid_time', 'longitude', 'latitude', 'precipitation_mm'];
 const modelId = 'weathernext_3_0_0_0p1deg';
 const maxBytes = 30 * 1024 * 1024;
 const maxFrames = 72;
 const step = 0.1;
 const hour = 3600;

 function timestamp(value) {
  if (!/^\d{4}-\d\d-\d\d[T ]\d\d:\d\d:\d\d(?:\.0+)?(?:Z| UTC|\+00(?::00)?)$/.test(value)) return NaN;
  const iso = value.replace(' ', 'T').replace(/(?: UTC|\+00(?::00)?)$/, 'Z');
  return Date.parse(iso) / 1000;
 }

 function fields(line) {
  // The export uses only numeric fields, UTC timestamps and a fixed product ID.
  return line.split(',').map(field => field.trim().replace(/^"([^"\r\n]*)"$/, '$1'));
 }

 function parse(csv) {
  if (typeof csv !== 'string' || csv.length > maxBytes) throw Error('ไฟล์ WeatherNext ใหญ่เกินกำหนด');
  const lines = csv.replace(/^\uFEFF/, '').trimEnd().split(/\r?\n/);
  if (fields(lines[0]).join(',') !== columns.join(',')) throw Error('หัวตาราง CSV ไม่ตรงกับคำสั่งส่งออก WeatherNext');
  const frames = new Map();
  let run;
  let west = Infinity, east = -Infinity, north = -Infinity, south = Infinity;

  for (const line of lines.slice(1)) {
   const row = fields(line);
   const [model, init, valid, longitude, latitude, precipitation] = row;
   const initTime = timestamp(init || ''), time = timestamp(valid || '');
   const lon = Number(longitude), lat = Number(latitude);
   const x = Math.round(lon / step), y = Math.round(lat / step);
   const amount = precipitation === '' || precipitation === 'NULL' ? null : Number(precipitation);
   if (row.length !== columns.length || model !== modelId || !Number.isSafeInteger(initTime) || initTime % hour ||
       !Number.isSafeInteger(time) || (time - initTime) % hour || time <= initTime || time - initTime > 360 * hour ||
       !longitude || !latitude || lon < 97.49999 || lon > 103.00001 || lat < 5.49999 || lat > 10.50001 ||
       !Number.isFinite(lon) || !Number.isFinite(lat) || Math.abs(lon / step - x) > 1e-4 || Math.abs(lat / step - y) > 1e-4 ||
       (amount !== null && (!Number.isFinite(amount) || amount < 0))) throw Error('พบพิกัด เวลา หรือค่าฝน WeatherNext ที่ไม่ถูกต้อง');
   run ??= initTime;
   if (run !== initTime) throw Error('โปรดส่งออกข้อมูลจากรอบแบบจำลองเดียว');
   if (!frames.has(time)) frames.set(time, new Map());
   if (frames.size > maxFrames) throw Error('รองรับสูงสุด 72 ช่วงเวลาต่อไฟล์');
   const cells = frames.get(time), key = `${x},${y}`;
   if (cells.has(key)) throw Error('พบจุดกริดซ้ำในเวลาเดียวกัน');
   cells.set(key, amount);
   west = Math.min(west, x); east = Math.max(east, x);
   south = Math.min(south, y); north = Math.max(north, y);
  }

  const nx = east - west + 1, ny = north - south + 1;
  if (!frames.size || nx < 2 || ny < 2) throw Error('กริด WeatherNext ต้องมีอย่างน้อย 2 × 2 จุด');
  const times = [...frames.keys()].sort((a, b) => a - b);
  const results = times.map((time, i) => {
   const cells = frames.get(time);
   if (i && time - times[i - 1] !== hour) throw Error('ช่วงเวลา WeatherNext ไม่ต่อเนื่อง');
   if (cells.size !== nx * ny) throw Error('กริด WeatherNext ไม่ครบในบางชั่วโมง');
   const rain = Array.from({length: nx * ny}, (_, j) => cells.get(`${west + j % nx},${north - Math.floor(j / nx)}`));
   if (!rain.some(Number.isFinite)) throw Error('ไม่มีค่าฝน WeatherNext ในบางชั่วโมง');
   return {start: time - hour, time, rain};
  });
  return {
   model_id: modelId, model_run_at: run, frames: results,
   forecast_window_start: results[0].start, forecast_window_end: results.at(-1).time,
   grid: {nx, ny, west: west / 10, east: east / 10, north: north / 10, south: south / 10, dx: step, dy: step}
  };
 }

 function validateLive(value) {
  const {model_id, model_run_at:run, collected_at:collected, grid, frames,
   forecast_window_start:first, forecast_window_end:end}=value??{};
  const expected={nx:56,ny:51,west:97.5,east:103,south:5.5,north:10.5,dx:step,dy:step};
  if(model_id!==modelId||![run,collected,first,end].every(Number.isSafeInteger)||
   run%hour||first%hour||run>first||run<first-24*hour||Math.floor(collected/hour)*hour!==first||
   end!==first+25*hour||!grid||!Object.entries(expected).every(([key, amount])=>grid[key]===amount)||
   !Array.isArray(frames)||frames.length!==25||!frames.every((frame,index)=>
    frame?.start===first+index*hour&&frame.time===frame.start+hour&&Array.isArray(frame.rain)&&
    frame.rain.length===expected.nx*expected.ny&&frame.rain.some(Number.isFinite)&&
    frame.rain.every(amount=>amount===null||(Number.isFinite(amount)&&amount>=0)))) {
   throw Error('ข้อมูล WeatherNext รอบอัตโนมัติไม่สมบูรณ์');
  }
  return {...value,live:true};
 }

 return Object.freeze({parse, validateLive, maxBytes});
})();

if (typeof module !== 'undefined') module.exports = LabWeatherNext;
