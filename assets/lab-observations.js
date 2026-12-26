'use strict';

const LabObservations = (() => {
 const gistda='https://api.air.gistda.or.th/api/v1/admin';
 const ddpm='https://cctv.disaster.go.th/api/webrtc/public-frame.jpeg';
 const cameras=[
  ['KRI01','สะพานบ้านแม่น้ำน้อย'],
  ['KRI02','สะพานปากแกแซง'],
  ['KRI03','สะพานวังโพ'],
  ['KRI04','สะพานวัดหินแท่น'],
  ['KRI05','สะพานหนองหญ้า'],
  ['KRI06','สะพานบ้านช่องสะเดา'],
  ['KRI07','สะพานหลวงพ่อลำใย (ลาดหญ้า)'],
  ['KRI09','สะพาน ยธ. หนองปรือ']
 ];
 const dateTime=new Intl.DateTimeFormat('th-TH',{timeZone:'Asia/Bangkok',dateStyle:'medium',timeStyle:'short'});
 const dateOnly=new Intl.DateTimeFormat('th-TH',{timeZone:'Asia/Bangkok',dateStyle:'medium'});
 const number=new Intl.NumberFormat('th-TH',{maximumFractionDigits:2});
 const unit='µg/m³';
 const timestamp=value=>typeof value==='string'
  ?Date.parse(value.replace(' ','T').replace(/([+-]\d{2})$/,'$1:00')):NaN;
 const formatTime=value=>{const time=timestamp(value);return Number.isFinite(time)?dateTime.format(time):'–';};
 function formatDate(value){
  const time=Date.parse(value);
  return typeof value==='string'&&Number.isFinite(time)?dateOnly.format(time):'–';
 }
 const display=value=>Number.isFinite(value)?number.format(value):'–';
 const element=(tag,content,className)=>{
  const node=document.createElement(tag);
  if(content)node.textContent=content;
  if(className)node.className=className;
  return node;
 };
 function select(label,options){
  const field=element('label',label),control=element('select');
  for(const [id,text] of options){
   const option=element('option',text);
   option.value=id;
   control.append(option);
  }
  field.append(control);
  return {field,control};
 }
 function button(label,action){
  const control=element('button',label,'lab-secondary');
  control.type='button';control.onclick=action;
  return control;
 }
 function source(label,url){
  const link=element('a',label,'lab-obs-source');
  link.href=url;link.target='_blank';link.rel='noopener noreferrer';
  return link;
 }
 function table(columns,rows){
  const wrapper=element('div','','lab-obs-scroll'),grid=element('table'),heading=grid.createTHead().insertRow();
  columns.forEach(label=>{
   const cell=element('th',label);cell.scope='col';heading.append(cell);
  });
  const body=grid.createTBody();
  rows.forEach(row=>{
   const tr=body.insertRow();
   row.forEach(value=>{
    const cell=tr.insertCell();
    if(typeof value==='string')cell.textContent=value;
    else cell.append(value);
   });
  });
  wrapper.append(grid);
  return wrapper;
 }
 function readings(values){
  return (Array.isArray(values)?values:[]).filter(row=>Array.isArray(row)&&
   Number.isFinite(row[0])&&row[0]>=0&&Number.isFinite(timestamp(row[1])));
 }
 async function json(url,signal){
  const response=await fetch(url,{signal,credentials:'omit',redirect:'error',cache:'no-cache'});
  if(!response.ok)throw Error('HTTP '+response.status);
  return response.json();
 }
 function cameraUrl(id,minute){
  if(!cameras.some(([station])=>id===station+'-01'||id===station+'-02'))throw Error('รหัสกล้องไม่อยู่ในรายการ');
  return ddpm+'?'+new URLSearchParams({src:id,t:String(minute)});
 }
 function create(panel){
  let kind='forecast',pending=null,pointRequest=null;
  function cancel(){
   pending?.abort();pointRequest?.abort();pending=pointRequest=null;
   panel.replaceChildren();kind='forecast';
  }
  async function readPoint(query,parent){
   pointRequest?.abort();
   const request=new AbortController();pointRequest=request;
   parent.replaceChildren(element('p','กำลังโหลดค่าฝุ่น…'));
   const timeout=setTimeout(()=>request.abort(),10000);
   try{
    const response=await json(gistda+'?'+new URLSearchParams({...query,pollutant:'pm25'}),request.signal);
    const data=response.data, measured=timestamp(data?.source?.latestDatetime);
    if(response.status!==200||!Number.isFinite(data?.value)||data.value<0||!Number.isFinite(measured))throw Error();
    if(pointRequest!==request||kind!=='air')return;
    const title=element('h3',data.location?.locationNameTh||'จุดที่เลือก');
    const value=element('strong',display(data.value)+' '+unit,'lab-obs-value');
    const age=Date.now()-measured>3*3600000?' · ข้อมูลเกิน 3 ชม.':'';
    parent.replaceChildren(title,value,element('p',formatTime(data.source.latestDatetime)+age));
    const predictions=readings(data.prediction).slice(0,3);
    if(predictions.length){
     parent.append(element('h4','พยากรณ์ 3 ชั่วโมง'),table(['เวลาไทย',unit],predictions.map(([amount,time])=>[formatTime(time),display(amount)])));
    }
    const history=readings(data.graphHistory24hrs).slice(-24).reverse();
    if(history.length){
     const details=element('details');
     details.append(element('summary','ย้อนหลัง '+history.length+' ชั่วโมง'),table(['เวลาไทย',unit],history.map(([amount,time])=>[formatTime(time),display(amount)])));
     parent.append(details);
    }
   }catch{
    if(pointRequest===request&&kind==='air')parent.replaceChildren(element('p','ยังไม่มีข้อมูลเช็คฝุ่นสำหรับจุดนี้ หรือเชื่อมต่อไม่ได้'));
   }finally{
    clearTimeout(timeout);
    if(pointRequest===request)pointRequest=null;
   }
  }
  async function air(signal){
   const title=element('h3','เช็คฝุ่น GISTDA'), rows=element('div'), detail=element('div','','lab-obs-detail');
   detail.id='lab-air-detail';detail.setAttribute('aria-live','polite');
   panel.append(title,element('p','เลือกจังหวัดในรายการ หรือแตะแผนที่เพื่อดูค่าตามพิกัด'),detail,rows,
    source('ที่มา GISTDA เช็คฝุ่น','https://air.gistda.or.th/service'));
   rows.append(element('p','กำลังโหลดค่าฝุ่นรายจังหวัด…'));
   try{
    const result=await json(gistda+'/current/provinces?country_code=THA&pollutant=pm25',signal);
    if(signal.aborted)return;
    const data=result.data, provinces=(data?.provinces||[]).filter(row=>/^\d{2}$/.test(row.provinceId)&&
     typeof row.provinceNameTh==='string'&&Number.isFinite(row.currentValue)&&row.currentValue>=0)
     .sort((a,b)=>b.currentValue-a.currentValue);
    if(result.status!==200||!provinces.length)throw Error();
    const measured=timestamp(data.source?.latestDatetime);
    const note=element('p',`${provinces.length} จังหวัด · ${formatTime(data.source?.latestDatetime)}`+
     (Date.now()-measured>3*3600000?' · ข้อมูลเกิน 3 ชม.':''));
    const filter=element('input');filter.type='search';filter.placeholder='ค้นหาจังหวัด';
    filter.setAttribute('aria-label','ค้นหาจังหวัดที่มีข้อมูลฝุ่น');
    const list=element('div');
    const update=()=>{
     const visible=provinces.filter(province=>province.provinceNameTh.includes(filter.value.trim()));
     list.replaceChildren(visible.length?table(['จังหวัด','ล่าสุด '+unit],visible.map(province=>[
      button(province.provinceNameTh,()=>readPoint({id:province.provinceId},detail)),display(province.currentValue)
     ])):element('p','ไม่พบจังหวัด'));
    };
    filter.oninput=update;rows.replaceChildren(note,filter,list);update();
   }catch{if(!signal.aborted)rows.replaceChildren(element('p','โหลดค่าฝุ่นรายจังหวัดไม่สำเร็จ'));}
  }
  async function water(signal){
   const cards=element('div','','lab-obs-cards'),stations=element('div');
   panel.append(element('h3','สถานการณ์น้ำ DWR'),cards,stations,
    source('ที่มา ระบบสถานการณ์น้ำ กรมทรัพยากรน้ำ','https://namsai.dwr.go.th/situation'));
   cards.append(element('p','กำลังโหลดข้อมูลน้ำ…'));
   try{
    let result, saved=false;
    try{result=await json('data/live/dwr-lab.json',signal);}
    catch(error){
     if(signal.aborted)throw error;
     result=await json('data/dwr-lab-reference.json',signal);saved=true;
    }
    if(signal.aborted)return;
    if(!Array.isArray(result.cards)||!Array.isArray(result.stations))throw Error();
    cards.replaceChildren(...result.cards.map(row=>{
     const card=element('section','','lab-obs-card');
     card.append(element('h4',row.label),element('strong',display(row.value)+' '+(row.unit||'')),
      element('p',row.sub),element('small','ข้อมูล '+formatDate(row.asOf)));
     if(row.note)card.append(element('p',row.note));
     return card;
    }));
    cards.prepend(element('p',(saved?'ชุดสำรอง ณ ':'ดึงข้อมูลจาก DWR เมื่อ ')+formatTime(result.retrievedAt)+' น.'));
    const provinces=[...new Set(result.stations.map(row=>row.province).filter(Boolean))].sort((a,b)=>a.localeCompare(b,'th'));
    const selector=select('จังหวัด',[['','ทั้งหมด'],...provinces.map(name=>[name,name])]);
    const section=element('div');
    const update=()=>{
     const rows=result.stations.filter(row=>!selector.control.value||row.province===selector.control.value);
     section.replaceChildren(element('p',rows.length+' สถานี · แสดงตามลำดับจาก DWR'),
      table(['สถานี','ระดับน้ำ ม.รทก.','เวลาตรวจวัด'],rows.map(row=>{
       const station=element('div');
       station.append(element('strong',row.name_th),element('small',
        [row.province,row.river_name,row.agency].filter(Boolean).join(' · ')));
       return [station,display(row.waterlevel_msl),formatTime(row.waterlevel_datetime)];
      })));
    };
    selector.control.onchange=update;
    stations.replaceChildren(element('h4','ระดับน้ำรายสถานี'),selector.field,section);update();
   }catch{if(!signal.aborted)cards.replaceChildren(element('p','ยังไม่มีข้อมูลสถานการณ์น้ำที่โหลดได้'));}
  }
  function camera(){
   const selector=select('จุดเฝ้าระวัง',cameras.map(([id,name])=>[id,name]));
   const channel=select('กล้อง',[['01','กล้อง 1'],['02','กล้อง 2']]);
   const card=element('div','','lab-camera-card'), live=element('p');
   live.setAttribute('aria-live','polite');
   const show=()=>{
    const id=selector.control.value+'-'+channel.control.value;
    const image=element('img');
    image.alt='ภาพนิ่งจาก '+selector.control.selectedOptions[0].textContent+' · '+channel.control.selectedOptions[0].textContent;
    image.referrerPolicy='no-referrer';
    image.onload=()=>{if(image.isConnected)live.textContent='ภาพนิ่งล่าสุดที่ต้นทางส่ง · โหลด '+dateTime.format(Date.now())+' น.';};
    image.onerror=()=>{if(image.isConnected){image.remove();live.textContent='ต้นทางยังไม่มีภาพจากกล้องนี้ ลองเลือกกล้องอื่นหรือโหลดใหม่';}};
    live.textContent='กำลังโหลดภาพ…';
    card.replaceChildren(image);
    image.src=cameraUrl(id,Math.floor(Date.now()/60000));
   };
   selector.control.onchange=channel.control.onchange=show;
   panel.append(element('h3','กล้อง ปภ. · กาญจนบุรี'),selector.field,channel.field,
    button('โหลดภาพใหม่',show),card,live,source('ที่มา ระบบกล้อง ปภ.','https://cctv.disaster.go.th/'));
   show();
  }
  function open(next){
   cancel();kind=next;
   if(kind==='camera'){camera();return;}
   if(!['air','water'].includes(kind))return;
   pending=new AbortController();
   const request=pending;
   const timeout=setTimeout(()=>request.abort('timeout'),12000);
   const load=kind==='air'?air:water;
   load(request.signal).finally(()=>{
    clearTimeout(timeout);
    if(pending!==request)return;
    pending=null;
    if(request.signal.reason==='timeout')panel.replaceChildren(element('p','โหลดข้อมูลเกินเวลา กรุณาเลือกหมวดนี้ใหม่อีกครั้ง'));
   });
  }
  function onMapClick(point){
   if(kind!=='air')return;
   const detail=panel.querySelector('#lab-air-detail');
   if(detail)readPoint({lat:point.lat.toFixed(4),lon:point.lng.toFixed(4)},detail);
  }
  return {open,cancel,onMapClick};
 }
 return Object.freeze({create,cameraUrl});
})();

if(typeof module!=='undefined')module.exports=LabObservations;
