'use strict';
const rainViewerRasterPalette=typeof require==='function'?require('./rainviewer-tmd.js'):typeof RainViewerTMD!=='undefined'?RainViewerTMD:null;

// One MapLibre camera drives the basemap, terrain, rain and observation layers.
// Rebuild overlay sources after a style change without changing the camera.
class WeatherMap {
  constructor(container,{isolated=false}={}) {
    this.isolated=isolated;
    maplibregl.addProtocol('pmtiles', new pmtiles.Protocol().tile);
    rainViewerRasterPalette.install(maplibregl);
    this.gl = new maplibregl.Map({container, style:{version:8,sources:{},layers:[]},
      center:[100.4767,7.0084],zoom:10,maxZoom:19,maxPitch:70,attributionControl:false});
    this.gl.addControl(new maplibregl.ScaleControl({unit:'metric'}),'bottom-left');
    this.gl.addControl(new maplibregl.AttributionControl({compact:true}),'bottom-right');
    this.groups = new Map();
    this.terrain = false;
    this.sequence = 0;
    this.base = '';
    this.rains = new Map();
    this.relief=false;
    this.ready=false;
    this.gl.on('style.load',()=>{this.ready=true;this.restore();});
    // Cluster counts are drawn locally. A missing remote font used to hide the
    // whole cluster symbol on Positron (Noto Sans Medium returned HTTP 404).
    this.gl.on('styleimagemissing',event=>{
      const match=/^rm-camera-cluster-(\d{1,4})$/.exec(event.id);
      if(match&&!this.gl.hasImage(event.id))this.gl.addImage(event.id,makeMapIcon('cluster',false,Number(match[1])),{pixelRatio:2});
    });
    this.gl.on('error',event=>{
      if(event.error?.name==='AbortError'||/(?:AbortError|signal is aborted|operation was aborted)/i.test(event.error?.message||''))return;
      console.warn('Map renderer:',event.error?.message||'source error');
      if(this.isolated)return;
      const source=event.sourceId;
      if(source?.startsWith('rm-rain-'))document.getElementById('radar-status').textContent='ภาพเฟรมนี้ไม่พร้อม กรุณาเปลี่ยนเวลา';
      if(source==='terrain-dem')document.getElementById('terrain-status').textContent='DEM ยังโหลดไม่ได้ · ลองมุมมอง 2D';
      if(source==='osm'&&this.base==='natural')document.getElementById('terrain-status').textContent='ข้อมูลพื้นแผนที่บางส่วนยังไม่พร้อม · สลับพื้นแผนที่ได้';
    });
    this.gl.on('click',event=>this.handleMapClick(event));
    this.gl.on('move',()=>this.wind?.clear());
    this.gl.on('movestart',()=>this.tooltip?.remove());
  }
  handleMapClick(event){
    const layers=[...this.groups.keys()].filter(id=>this.groups.get(id).on).flatMap(id=>[`rm-${id}-point`,`rm-${id}-cluster`]).filter(id=>this.gl.getLayer(id));
    const p=event.point,r=12;
    const hits=layers.length?this.gl.queryRenderedFeatures([[p.x-r,p.y-r],[p.x+r,p.y+r]],{layers}):[];
    const points=hits.filter(f=>f.layer.id.endsWith('-point')).sort((a,b)=>{
      const distance=f=>{const q=this.gl.project(f.geometry.coordinates);return Math.hypot(q.x-p.x,q.y-p.y);};return distance(a)-distance(b);
    });
    const feature=points[0]||hits[0];
    if(feature){
      const source=feature.layer.id.replace(/-(point|cluster)$/,'');
      if(feature.layer.id.endsWith('-point'))this.groups.get(source.slice(3))?.onClick(Number(feature.properties.index));
      else this.gl.getSource(source).getClusterExpansionZoom(feature.properties.cluster_id).then(zoom=>this.gl.easeTo({center:feature.geometry.coordinates,zoom})).catch(()=>{});
      return;
    }
    this.onMapClick?.(event.lngLat);
  }
  flyTo(point,zoom,options={}) { this.gl.flyTo({center:[point[1],point[0]],zoom,duration:options.duration?options.duration*1000:900}); }
  getCenter() { return this.gl.getCenter(); }
  setCurrentLocation(lat,lon){
    if(!Number.isFinite(lat)||!Number.isFinite(lon)||Math.abs(lat)>90||Math.abs(lon)>180)return;
    if(!this.locationMarker){
      const element=document.createElement('button');element.type='button';element.className='current-location-marker';
      element.setAttribute('aria-label','ตำแหน่งปัจจุบันของคุณ');element.title='ตำแหน่งปัจจุบันของคุณ';
      element.addEventListener('click',event=>{event.stopPropagation();const p=this.locationMarker.getLngLat();this.gl.flyTo({center:[p.lng,p.lat],zoom:Math.max(this.gl.getZoom(),12)});});
      this.locationMarker=new maplibregl.Marker({element,anchor:'center'}).setLngLat([lon,lat]).addTo(this.gl);
    }else this.locationMarker.setLngLat([lon,lat]);
  }
  async setBase(base) {
    const request=++this.sequence;
    const response=await fetch(base.style,{signal:AbortSignal.timeout(20000)});
    if(!response.ok)throw Error(`Style HTTP ${response.status}`);
    const style=await response.json();
    if(request!==this.sequence)return false;
    this.base=base.id;
    this.ready=false;
    this.gl.setStyle(style,{diff:false});
    return true;
  }
  setRasterBase(base) {
    ++this.sequence;
    this.base=base.id;
    this.ready=false;
    this.gl.setStyle({version:8,glyphs:'https://s3-public.elemnt.earth/elemnt-opendata/styles/fonts/{fontstack}/{range}.pbf',
      sources:{base:{type:'raster',tiles:[base.url],tileSize:256,maxzoom:base.maxzoom||19,attribution:base.credit}},
      layers:[{id:'base',source:'base',type:'raster'}]},{diff:false});
  }
  restore() {
    this.tooltip?.remove();
    if(!this.gl.getSource('terrain-dem'))this.gl.addSource('terrain-dem',{type:'raster-dem',tiles:['https://tiles.mapterhorn.com/{z}/{x}/{y}.webp'],encoding:'terrarium',tileSize:512,maxzoom:12,attribution:'<a href="https://mapterhorn.com/attribution">© Mapterhorn</a>'});
    this.gl.setTerrain(this.terrain?{source:'terrain-dem',exaggeration:1.2}:null);
    this.syncRelief();
    this.ensureMapIcons();
    this.syncRain();
    this.groups.forEach((group,id)=>this.syncPoints(id));
    const credit=document.getElementById('elemnt-credit');if(credit&&!this.isolated)credit.hidden=this.base!=='natural';
  }
  setRelief(on){this.relief=on;if(this.ready)this.syncRelief();}
  syncRelief(){
    const layers=this.gl.getStyle().layers;
    const existing=layers.filter(l=>l.type==='hillshade'||l.type==='color-relief'||l.id==='ocean-relief');
    if(!existing.some(l=>l.type==='hillshade')){
      const before=layers.find(l=>l.type==='symbol')?.id;
      this.gl.addLayer({id:'rm-base-hillshade',type:'hillshade',source:'terrain-dem',paint:{'hillshade-exaggeration':.5,'hillshade-shadow-color':'#52665d','hillshade-highlight-color':'#fffdf5','hillshade-accent-color':'#a7b0a3'}},before);
    }
    this.gl.getStyle().layers.filter(l=>l.type==='hillshade'||l.type==='color-relief'||l.id==='ocean-relief').forEach(l=>this.gl.setLayoutProperty(l.id,'visibility',this.relief?'visible':'none'));
  }
  setTerrain(on) {
    this.terrain=on;
    if(this.ready)this.gl.setTerrain(on?{source:'terrain-dem',exaggeration:1.2}:null);
    this.gl.easeTo({pitch:on?55:0,duration:650});
  }
  setPoints(id,features,on,onClick) {
    this.groups.set(id,{features,on,onClick});
    this.syncPoints(id);
  }
  enablePoints(id,on) { const group=this.groups.get(id);if(group){group.on=on;this.syncPoints(id);} }
  syncPoints(id) {
    if(!this.ready)return;
    const group=this.groups.get(id),sourceId=`rm-${id}`;
    if(!group)return;
    const data={type:'FeatureCollection',features:group.features};
    if(this.gl.getSource(sourceId))this.gl.getSource(sourceId).setData(data);
    else {
      this.gl.addSource(sourceId,{type:'geojson',data,cluster:['cameras','windycams'].includes(id),clusterRadius:38,clusterMaxZoom:15});
      // A nearly transparent hit area covers the full camera-cluster badge.
      this.gl.addLayer({id:`${sourceId}-cluster`,type:'circle',source:sourceId,filter:['has','point_count'],paint:{'circle-radius':25,'circle-color':'#354354','circle-opacity':.001}});
      this.gl.addLayer({id:`${sourceId}-count`,type:'symbol',source:sourceId,filter:['has','point_count'],layout:{'icon-image':['concat','rm-camera-cluster-',['to-string',['get','point_count']]],'icon-allow-overlap':true,'icon-ignore-placement':true}});
      if(['thaiwater','rain','dam','devstations'].includes(id)){
        const colors={thaiwater:'#247cce',rain:'#18a787',dam:'#8b62b0',devstations:'#df861c'};
        const radius={thaiwater:[4,6],rain:[3,5],dam:[6,9],devstations:[5,7]}[id];
        this.gl.addLayer({id:`${sourceId}-point`,type:'circle',source:sourceId,paint:{'circle-radius':['interpolate',['linear'],['zoom'],5,radius[0],12,radius[1]],'circle-color':colors[id],'circle-opacity':['case',['get','old'],.45,.9],'circle-stroke-color':'#ffffff','circle-stroke-width':id==='dam'?2.5:1.2}});
      }else this.gl.addLayer({id:`${sourceId}-point`,type:'symbol',source:sourceId,filter:['!', ['has','point_count']],layout:{'icon-image':['case',['get','old'],`rm-${id}-old`,`rm-${id}-new`],'icon-anchor':'bottom','icon-size':['interpolate',['linear'],['zoom'],5,.83,12,1,16,1.1],'icon-allow-overlap':true,'icon-ignore-placement':true}});
      // Layer listeners survive style changes; register each pair just once.
      if(!this.boundGroups)this.boundGroups=new Set();
      if(!this.boundGroups.has(id)) {
        this.boundGroups.add(id);
        [`${sourceId}-point`,`${sourceId}-cluster`].forEach(layer=>{
          this.gl.on('mouseenter',layer,event=>{
            this.gl.getCanvas().style.cursor='pointer';
            const feature=event.features?.[0];if(!feature)return;
            const text=feature.properties.point_count?`กล้อง ${feature.properties.point_count} จุด · กดเพื่อซูมเข้า`:feature.properties.title;
            this.tooltip?.remove();this.tooltip=new maplibregl.Popup({closeButton:false,closeOnClick:false,offset:layer.endsWith('point')?[0,-35]:[0,-17],className:'map-pin-tooltip'})
              .setLngLat(feature.geometry.coordinates).setText(text||'ดูรายละเอียด').addTo(this.gl);
          });
          this.gl.on('mouseleave',layer,()=>{this.gl.getCanvas().style.cursor='';this.tooltip?.remove();});
        });
      }
    }
    ['point','cluster','count'].forEach(suffix=>this.gl.setLayoutProperty(`${sourceId}-${suffix}`,'visibility',group.on?'visible':'none'));
  }
  setRain(frame,kind='radar') {this.rains.set(kind,frame);this.syncRain(kind);}
  isRainReady(kind){
    if(!this.ready)return false;
    const id=`rm-rain-${kind}`;
    try{return !this.gl.getSource(id)||this.gl.isSourceLoaded(id);}catch{return true;}
  }
  syncRain(kind) {
    if(!this.ready)return;
    const keys=kind?[kind]:[...this.rains.keys()];
    keys.forEach(key=>{
      const id=`rm-rain-${key}`;
      const frame=this.rains.get(key),existing=this.gl.getSource(id);
      this.rainSignatures??=new Map();
      const signature=frame?JSON.stringify(makeRainSource(frame)):null;
      if(existing&&signature&&this.rainSignatures.get(key)===signature)return;
      if(frame&&existing){
        const source=makeRainSource(frame);
        if(source.type==='image'&&typeof existing.updateImage==='function'){existing.updateImage({url:source.url,coordinates:source.coordinates});this.rainSignatures.set(key,signature);return;}
        if(source.type==='raster'&&typeof existing.setTiles==='function'){existing.setTiles(source.tiles);this.rainSignatures.set(key,signature);return;}
      }
      if(this.gl.getLayer(id))this.gl.removeLayer(id);
      if(this.gl.getSource(id))this.gl.removeSource(id);
      if(!frame)return;
      this.gl.addSource(id,makeRainSource(frame));
      this.rainSignatures.set(key,signature);
      const before=this.gl.getStyle().layers.find(layer=>layer.type==='symbol'||layer.id.startsWith('rm-')&&!layer.id.startsWith('rm-base-')&&!layer.id.startsWith('rm-rain-'))?.id;
      this.gl.addLayer({id,source:id,type:'raster',paint:{'raster-opacity':key==='rainviewer'?.46:.6,'raster-fade-duration':200}},before);
    });
  }
  setWind(records) {
    this.baseWindRecords=records;
    this.renderWindRecords();
  }
  setExperimentalWind(records){
    this.experimentalWindRecords=records;
    this.renderWindRecords();
  }
  renderWindRecords(){
    this.wind?.destroy();this.wind=null;
    const records=this.experimentalWindRecords||this.baseWindRecords;
    if(records)this.wind=new WindParticles(this.gl,records,this.windContrast||3,this.windMotion!==false);
  }
  setWindContrast(value){this.windContrast=value;if(this.wind){this.wind.contrast=value;this.wind.clear();}}
  setWindMotion(on){this.windMotion=on;if(this.wind){this.wind.motion=on;this.wind.clear();}}
  ensureMapIcons() {
    ['cameras','water','weather','windycams'].forEach(type=>{
      [false,true].forEach(old=>{
        const id=`rm-${type}-${old?'old':'new'}`;
        if(!this.gl.hasImage(id))this.gl.addImage(id,makeMapIcon(type,old),{pixelRatio:2});
      });
    });
    if(!this.gl.hasImage('rm-cluster-camera'))this.gl.addImage('rm-cluster-camera',makeMapIcon('cluster',false),{pixelRatio:2});
  }
}

// Original canvas artwork, inspired by the reference's pin / online-badge
// hierarchy. Raster textures are redrawn per style and remain sharp on retina.
function makeMapIcon(type,old,count) {
  const canvas=document.createElement('canvas');canvas.width=type==='cluster'?96:72;canvas.height=type==='cluster'?54:88;
  const c=canvas.getContext('2d');c.lineCap='round';c.lineJoin='round';
  if(type==='cluster'){
    c.fillStyle='#354354';c.strokeStyle='#fff';c.lineWidth=4;c.beginPath();c.roundRect(3,4,90,46,23);c.fill();c.stroke();
    drawCameraGlyph(c,16,16,25,'#fff');
    if(count!=null){c.fillStyle='#fff';c.font=`600 ${count>99?21:25}px Sarabun, sans-serif`;c.textAlign='center';c.textBaseline='middle';c.fillText(String(count),66,28);}
  }else{
    const color=type==='water'?'#247cff':type==='weather'?'#3f91ed':type==='windycams'?'#985b8e':'#334155';
    c.shadowColor='#243b4d44';c.shadowBlur=5;c.shadowOffsetY=3;
    c.beginPath();c.moveTo(36,83);c.bezierCurveTo(30,75,9,54,9,36);c.arc(36,36,27,Math.PI,0);c.bezierCurveTo(63,54,42,75,36,83);c.closePath();
    c.fillStyle=type==='cameras'?'#f8fafb':type==='windycams'?'#faedf5':'#ddecff';c.fill();c.shadowBlur=0;c.shadowOffsetY=0;c.lineWidth=3;c.strokeStyle='#fff';c.stroke();
    c.strokeStyle=old?'#7c8c99':color;c.lineWidth=2.5;
    c.beginPath();c.arc(36,36,22,0,Math.PI*2);c.stroke();
    if(type==='cameras'||type==='windycams')drawCameraGlyph(c,22,27,28,old?'#7c8c99':color);
    else if(type==='water'){
      c.strokeStyle=old?'#7c8c99':color;c.lineWidth=3;
      [27,36,45].forEach(y=>{c.beginPath();c.moveTo(20,y);for(let x=20;x<52;x+=8)c.bezierCurveTo(x+3,y-7,x+5,y+7,x+8,y);c.stroke();});
    }else{
      c.strokeStyle=old?'#7c8c99':color;c.lineWidth=2.7;c.beginPath();c.moveTo(24,37);c.bezierCurveTo(18,37,19,25,29,25);c.bezierCurveTo(31,16,46,19,47,29);c.bezierCurveTo(58,29,55,39,48,39);c.lineTo(25,39);c.stroke();
      [29,38,47].forEach(x=>{c.beginPath();c.moveTo(x,45);c.lineTo(x-3,51);c.stroke();});
    }
    c.beginPath();c.arc(57,13,8,0,Math.PI*2);c.fillStyle=old?'#8797a2':'#17b99a';c.fill();c.strokeStyle='#fff';c.lineWidth=3;c.stroke();
  }
  return c.getImageData(0,0,canvas.width,canvas.height);
}
function drawCameraGlyph(c,x,y,size,color){
  c.strokeStyle=color;c.lineWidth=2.5;c.beginPath();c.roundRect(x,y,size*.67,size*.58,4);c.moveTo(x+size*.67,y+size*.14);c.lineTo(x+size,y);c.lineTo(x+size,y+size*.58);c.lineTo(x+size*.67,y+size*.44);c.stroke();
}

// GFS vectors are interpolated geographically, then projected through MapLibre's
// current camera. Their position remains geographic at any bearing and pitch.
function sampleWind(records,longitude,latitude) {
  const u=records?.find(r=>r.header.parameterNumber===2),v=records?.find(r=>r.header.parameterNumber===3);
  if(!u||!v)return null;
  const h=u.header,x=(longitude-h.lo1)/h.dx,y=(h.la1-latitude)/h.dy;
  if(x<0||y<0||x>=h.nx-1||y>=h.ny-1)return null;
  const i=Math.floor(x),j=Math.floor(y),a=x-i,b=y-j;
  const interpolate=record=>{
    const values=[record.data[j*h.nx+i],record.data[j*h.nx+i+1],record.data[(j+1)*h.nx+i],record.data[(j+1)*h.nx+i+1]];
    if(values.some(n=>n==null||!Number.isFinite(n)))return null;
    return values[0]*(1-a)*(1-b)+values[1]*a*(1-b)+values[2]*(1-a)*b+values[3]*a*b;
  };
  const east=interpolate(u),north=interpolate(v);return east==null||north==null?null:[east,north];
}
class WindParticles {
  constructor(map,records,contrast=3,motion=true) {
    this.motion=motion;
    this.map=map;this.records=records;this.contrast=contrast;this.canvas=document.createElement('canvas');this.canvas.className='wind-canvas';
    this.canvas.setAttribute('aria-hidden','true');map.getCanvasContainer().appendChild(this.canvas);this.ctx=this.canvas.getContext('2d');this.particles=[];
    this.resize=()=>{
      this.width=map.getCanvas().clientWidth;this.height=map.getCanvas().clientHeight;
      const ratio=Math.min(devicePixelRatio||1,2);
      this.canvas.width=Math.round(this.width*ratio);this.canvas.height=Math.round(this.height*ratio);
      this.canvas.style.width=this.width+'px';this.canvas.style.height=this.height+'px';
      this.ctx.setTransform(ratio,0,0,ratio,0,0);this.particles=[];this.staticDrawn=false;
    };
    map.on('resize',this.resize);this.resize();this.frame=0;this.animate(0);
  }
  clear(){this.ctx.clearRect(0,0,this.width,this.height);this.particles=[];this.staticDrawn=false;}
  seed(){const p=this.map.unproject([Math.random()*this.width,Math.random()*this.height]);return {lon:p.lng,lat:p.lat,age:Math.random()*70};}
  animate(now) {
    this.raf=requestAnimationFrame(t=>this.animate(t));
    if(document.hidden||this.canvas.hidden||this.map.isMoving()||now-this.frame<40)return;
    const reduced=!this.motion;
    this.canvas.dataset.motion=reduced?'static':'animated';
    if(reduced&&this.staticDrawn)return;
    const dt=Math.min((now-this.frame)/1000||.04,.08);this.frame=now;
    const c=this.ctx,w=this.width,h=this.height;
    c.globalCompositeOperation='destination-in';c.fillStyle=`rgba(0,0,0,${Math.min(.94,.78+this.contrast*.04)})`;c.fillRect(0,0,w,h);c.globalCompositeOperation='source-over';
    const count=Math.min(innerWidth<700?650:2200,Math.floor(w*h/650));
    while(this.particles.length<count)this.particles.push(this.seed());
    const paths=[new Path2D(),new Path2D(),new Path2D()];
    // Animation is accelerated for readability; the data card gives true m/s.
    const acceleration=1800/Math.pow(2,Math.max(0,this.map.getZoom()-8));
    this.particles.forEach((p,index)=>{
      const velocity=sampleWind(this.records,p.lon,p.lat);
      if(!velocity||p.age++>90){this.particles[index]=this.seed();return;}
      const a=this.map.project([p.lon,p.lat]);
      p.lon+=velocity[0]*dt*acceleration/(111320*Math.cos(p.lat*Math.PI/180));p.lat+=velocity[1]*dt*acceleration/111320;
      const b=this.map.project([p.lon,p.lat]);
      if(b.x<0||b.y<0||b.x>w||b.y>h){this.particles[index]=this.seed();return;}
      const speed=Math.hypot(...velocity),path=paths[speed<4?0:speed<8?1:2];path.moveTo(a.x,a.y);
      if(reduced){const dx=b.x-a.x,dy=b.y-a.y,n=Math.hypot(dx,dy)||1,length=Math.min(24,10+speed);path.lineTo(a.x+dx/n*length,a.y+dy/n*length);}else path.lineTo(b.x,b.y);
    });
    // Cool, fine streaks retain the actual GFS direction and speed pattern.
    c.lineWidth=.4+this.contrast*.2;c.lineCap='round';
    ['rgba(47,139,177,.75)','rgba(20,158,173,.82)','rgba(58,117,183,.86)'].forEach((color,i)=>{c.strokeStyle=color;c.stroke(paths[i]);});
    this.staticDrawn=reduced;

  }
  destroy(){cancelAnimationFrame(this.raf);this.map.off('resize',this.resize);this.canvas.remove();}
}
function makeRainSource(frame){
  return frame.tile?{type:'raster',tiles:[frame.colour_scheme==='tmd'?rainViewerRasterPalette.tileURL(frame.tile):frame.tile],tileSize:256,maxzoom:7,attribution:'Radar © <a href="https://www.rainviewer.com/">RainViewer</a>'}:
      {type:'image',url:frame.image_url,coordinates:[[frame.bounds[0][1],frame.bounds[1][0]],[frame.bounds[1][1],frame.bounds[1][0]],[frame.bounds[1][1],frame.bounds[0][0]],[frame.bounds[0][1],frame.bounds[0][0]]]};
}
if(typeof module!=='undefined')module.exports={sampleWind,makeRainSource,WeatherMap,WindParticles};
