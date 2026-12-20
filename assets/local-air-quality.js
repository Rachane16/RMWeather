/* Current-location card uses the nearest fresh Air4Thai station, not map centre. */
(function(root){
 'use strict';
 const HOUR=3600000;
 function distanceKm(a,b){const r=Math.PI/180,dlat=(b.lat-a.lat)*r,dlon=(b.long-a.lon)*r,q=Math.sin(dlat/2)**2+Math.cos(a.lat*r)*Math.cos(b.lat*r)*Math.sin(dlon/2)**2;return 6371*2*Math.asin(Math.min(1,Math.sqrt(q)));}
 function nearestStation(data,location,now=Date.now(),radius=200){
  if(!Number.isFinite(location?.lat)||!Number.isFinite(location?.lon)||Math.abs(location.lat)>90||Math.abs(location.lon)>180)return null;
  return (data?.stations||[]).flatMap(station=>{const at=Date.parse(station.observed_at_utc);if(!Number.isFinite(station.pm25)||station.pm25<0||!Number.isFinite(at)||at>now||now-at>3*HOUR)return [];const distance=distanceKm(location,station);return distance<=radius?[{station,distance}]:[];}).sort((a,b)=>a.distance-b.distance)[0]||null;
 }
 if(typeof module!=='undefined')module.exports={nearestStation,distanceKm};
 if(typeof document==='undefined')return;
 const card=document.getElementById('local-air-card'),mobile=/Android|iPhone|iPad|iPod/i.test(navigator.userAgent)||(navigator.platform==='MacIntel'&&navigator.maxTouchPoints>1);let key='';
 function render(){
  card.classList.toggle('local-air-handheld',mobile||!root.workspaceUI?.desktopWebsite?.());
  const api=root.airQuality,data=api?.stationData(),location=root.currentLocation,near=nearestStation(data,location),failure=Boolean(api?.stationWarning()||data?.warning);
  let html;
  if(!location){html=`<div class="local-air-heading">Air4Thai · PM₂.₅ ใกล้คุณ</div><div class="local-air-empty">${root.locationPending?'กำลังค้นหาตำแหน่ง…':'เปิดตำแหน่งเพื่อดูสถานีใกล้คุณ'}</div><button class="local-air-locate" type="button" data-local-air-locate ${root.locationPending?'disabled':''}>ใช้ตำแหน่งฉัน</button>`;}
  else if(!near){html=`<div class="local-air-heading">Air4Thai · PM₂.₅ ใกล้คุณ</div><div class="local-air-empty">${!data?(failure?'โหลดข้อมูลสถานีไม่สำเร็จ':'กำลังโหลดข้อมูลสถานี…'):'ไม่มีสถานีที่มีค่าล่าสุดภายใน 200 กม.'}</div><small>${failure?'โหลดข้อมูลรอบใหม่ไม่สำเร็จ · ลองใหม่ภายหลัง':'ใช้สถานีที่รายงานไม่เกิน 3 ชั่วโมง'}</small>`;}
  else{
   const s=near.station,band=api.stationBand(s),extra=api.stationPollutants(s).filter(p=>p.key==='PM10'||p.key==='AQI');
   html=`<div class="local-air-heading">Air4Thai · PM₂.₅ ใกล้คุณ</div><div class="local-air-main">${band.image?`<img src="${band.image}" alt="ระดับ PM2.5 ${esc(band.label)}" width="58" height="62">`:''}<div><strong>${number(s.pm25,1)}<span> µg/m³</span></strong><div class="local-air-band" style="--local-band:${band.colour}">${esc(band.label)}</div></div></div><button class="local-air-station" type="button" data-air4thai-station="${esc(s.stationID)}">${esc(s.nameTH||s.stationID)} · ${number(near.distance,1)} กม. ↗</button><time>${esc(bangkokTime(s.observed_at_utc))} · เวลาไทย</time><small>เฉลี่ย 24 ชม. · อัปเดตรายชั่วโมง</small>${extra.length?`<div class="local-air-extras">${extra.map(p=>`<span>${p.label} <b>${esc(p.reported)}</b> ${p.unit}</span>`).join('')}</div>`:''}${failure?'<small class="local-air-warning">โหลดรอบใหม่ไม่สำเร็จ · คงเวลารายงานเดิม</small>':''}${root.locationError?'<small class="local-air-warning">ใช้ตำแหน่งอุปกรณ์ครั้งก่อน</small>':''}`;
  }
  if(key!==html){key=html;card.innerHTML=html;}
 }
 function refresh(){render();return root.airQuality?.loadStations();}
 card.addEventListener('click',event=>{if(event.target.closest('[data-local-air-locate]'))requestCurrentLocation(true);});
 root.addEventListener('rm-current-location',render);root.addEventListener('rm-air4thai-change',render);root.addEventListener('resize',render);
 root.localAirQuality={render,refresh};refresh();
})(typeof window!=='undefined'?window:globalThis);
