'use strict';

(()=>{
 const element=id=>document.getElementById(id),dialog=element('lab-dialog'),entry=element('lab-open'),form=element('lab-login-form');
 const access=createLabAccess();let revision=0,manifest=null;
 const status=message=>{element('lab-status').textContent=message;};
 function clearView(){
  ++revision;manifest=null;element('lab-private-content').replaceChildren();form.hidden=false;element('lab-workspace').hidden=true;
  element('lab-password').value='';entry.classList.remove('active');entry.setAttribute('aria-pressed','false');
 }
 access.onChange((identity,reason)=>{
  if(identity){form.hidden=true;element('lab-workspace').hidden=false;entry.classList.add('active');entry.setAttribute('aria-pressed','true');}
  else{clearView();if(reason==='expired')status('เซสชันหมดอายุ กรุณาเข้าสู่ระบบอีกครั้ง');}
 });
 function showManifest(value){
  if(value.scope!=='lab'||value.schema_version!==1||!Array.isArray(value.datasets))throw Error('ข้อมูลสถานะ LAB ไม่ถูกต้อง');
  manifest=value;const root=element('lab-private-content');root.replaceChildren();
  const heading=document.createElement('h3');heading.textContent='พื้นที่ทดลองพร้อมใช้งาน';
  const note=document.createElement('p');note.textContent=value.datasets.length?'มีชุดข้อมูลทดลอง '+value.datasets.length+' ชุด':'ยังไม่เปิดข้อมูลพยากรณ์ทดลอง · ข้อมูลสาธารณะยังทำงานแยกตามเดิม';
  const summary=document.createElement('dl');summary.className='lab-summary';
  for(const [label,text] of [['บัญชี',access.current()?.username||'—'],['สิ้นสุดเซสชัน',new Intl.DateTimeFormat('th-TH',{timeZone:'Asia/Bangkok',hour:'2-digit',minute:'2-digit'}).format(new Date(access.current().expires))+' น. · เวลาไทย'],['สถานะ','ทดสอบระบบเข้าสู่ระบบและการแยกข้อมูล']]){
   const dt=document.createElement('dt'),dd=document.createElement('dd');dt.textContent=label;dd.textContent=text;summary.append(dt,dd);
  }
  root.append(heading,note,summary);
 }
 async function loadManifest(){
  const version=++revision;status('กำลังตรวจสิทธิ์ LAB…');
  await access.validate();const value=await access.json('manifest.json');if(version!==revision||!access.current())return;
  showManifest(value);status('RMWeather LAB · พื้นที่ทดสอบที่ต้องเข้าสู่ระบบ');
 }
 entry.addEventListener('click',()=>{
  if(!dialog.open)dialog.showModal();element('lab-password').value='';
  if(access.current())loadManifest().catch(error=>status(error.message));else{clearView();status('เข้าสู่ระบบด้วยบัญชี LAB ที่ตั้งค่าไว้');element('lab-username').focus();}
 });
 element('lab-close').addEventListener('click',()=>dialog.close());
 dialog.addEventListener('click',event=>{if(event.target===dialog){const r=dialog.getBoundingClientRect();if(event.clientX<r.left||event.clientX>r.right||event.clientY<r.top||event.clientY>r.bottom)dialog.close();}});
 dialog.addEventListener('close',()=>{element('lab-password').value='';if(!access.current())access.clear();});
 form.addEventListener('submit',async event=>{
  event.preventDefault();const button=element('lab-login'),username=element('lab-username').value,password=element('lab-password').value;
  element('lab-password').value='';button.disabled=true;status('กำลังเข้าสู่ระบบ…');
  try{await access.login(username,password);await loadManifest();}catch(error){status(error.name==='AbortError'?'ยกเลิกคำขอแล้ว':error.message);}finally{button.disabled=false;}
 });
 element('lab-refresh').addEventListener('click',()=>loadManifest().catch(error=>status(error.message)));
 element('lab-logout').addEventListener('click',async()=>{
  try{await access.logout();status('ออกจากโหมด LAB แล้ว');dialog.close();}catch(error){status(error.message);}
 });
 document.addEventListener('visibilitychange',()=>{if(!document.hidden&&access.current()&&dialog.open)loadManifest().catch(error=>status(error.message));});
 window.addEventListener('pagehide',()=>{manifest=null;access.clear();});
})();
