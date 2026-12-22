/* Spatial display interpolation only: source measurements/model values stay intact. */
(function(root){
 'use strict';
 const colours=['#95dcff','#beea8f','#ffe593','#ffc295','#da8b85'];
 const levels=[0,15,25,37.5,75];
 const rgb=colours.map(c=>[1,3,5].map(i=>parseInt(c.slice(i,i+2),16)));
 const EARTH_KM_PER_DEGREE=111.195;
 const usable=s=>Number.isFinite(s.lon)&&Number.isFinite(s.lat)&&Number.isFinite(s.value)&&s.value>=0;

 function neighbours(samples,lon,lat,{radiusKm=120,count=8}={}){
  const result=[],cos=Math.cos(lat*Math.PI/180),limit=radiusKm*radiusKm;
  for(let i=0;i<samples.length;i++){
   const s=samples[i],dx=(s.lon-lon)*EARTH_KM_PER_DEGREE*cos,dy=(s.lat-lat)*EARTH_KM_PER_DEGREE,d2=dx*dx+dy*dy;
   if(d2>limit)continue;
   if(d2<1e-12)return [{index:i,weight:1,exact:true}];
   const item={index:i,d2,weight:1/d2};let at=result.length;
   while(at>0&&result[at-1].d2>d2)at--;
   if(at<count){result.splice(at,0,item);if(result.length>count)result.pop();}
  }
  return result;
 }
 function idw(samples,lon,lat,options={}){
  const points=samples.filter(usable),near=neighbours(points,lon,lat,options);
  if(!near.length||(!near[0].exact&&near.length<(options.minimum??3)))return null;
  let value=0,total=0;
  for(const n of near){value+=n.weight*points[n.index].value;total+=n.weight;}
  return value/total;
 }
 function rgba(value){
  if(!Number.isFinite(value)||value<0)return [0,0,0,0];
  let hi=levels.findIndex(v=>v>=value);if(hi<0)hi=levels.length-1;
  if(!hi||value>=levels.at(-1))return [...rgb[hi],180];
  const t=(value-levels[hi-1])/(levels[hi]-levels[hi-1]);
  return rgb[hi].map((v,i)=>Math.round(rgb[hi-1][i]+(v-rgb[hi-1][i])*t)).concat(180);
 }
 const mercator=lat=>Math.log(Math.tan(Math.PI/4+lat*Math.PI/360));
 const latitude=y=>(2*Math.atan(Math.exp(y))-Math.PI/2)*180/Math.PI;
 function createRenderer(grid,width=256){
  if(typeof document==='undefined'||!grid?.features?.length)return null;
  let west=180,east=-180,south=90,north=-90;
  const polygons=grid.features.flatMap(f=>f.geometry.type==='MultiPolygon'?f.geometry.coordinates:[f.geometry.coordinates]);
  for(const polygon of polygons)for(const ring of polygon)for(const [lon,lat] of ring){west=Math.min(west,lon);east=Math.max(east,lon);south=Math.min(south,lat);north=Math.max(north,lat);}
  const top=mercator(north),bottom=mercator(south),height=Math.ceil(width*(top-bottom)/((east-west)*Math.PI/180));
  const canvas=document.createElement('canvas');canvas.width=width;canvas.height=height;
  const ctx=canvas.getContext('2d',{willReadFrequently:true});
  const xy=(lon,lat)=>[(lon-west)/(east-west)*width,(top-mercator(lat))/(top-bottom)*height];
  ctx.fillStyle='#fff';
  for(const polygon of polygons){
   ctx.beginPath();
   for(const ring of polygon){ring.forEach(([lon,lat],i)=>{const [x,y]=xy(lon,lat);if(i)ctx.lineTo(x,y);else ctx.moveTo(x,y);});ctx.closePath();}
   ctx.fill('evenodd');
  }
  const mask=ctx.getImageData(0,0,width,height).data,cache=new Map();
  const coordinates=[[west,north],[east,north],[east,south],[west,south]];
  function prepare(samples,options){
   const key=JSON.stringify([options,samples.map(s=>[s.lon,s.lat])]);
   if(cache.has(key))return cache.get(key);
   const count=options.count??8,size=width*height;
   const indices=new Uint16Array(size*count),weights=new Float32Array(size*count),counts=new Uint8Array(size);
   for(let y=0;y<height;y++){
    const lat=latitude(top-(y+.5)/height*(top-bottom));
    for(let x=0;x<width;x++){
     const pixel=y*width+x;if(!mask[pixel*4+3])continue;
     const near=neighbours(samples,west+(x+.5)/width*(east-west),lat,options);
     if(!near.length||(!near[0].exact&&near.length<(options.minimum??3)))continue;
     counts[pixel]=near.length;
     near.forEach((n,k)=>{indices[pixel*count+k]=n.index;weights[pixel*count+k]=n.weight;});
    }
   }
   const prepared={indices,weights,counts,count};cache.set(key,prepared);
   if(cache.size>2)cache.delete(cache.keys().next().value);
   return prepared;
  }
  function image(input,options={},exclude=null){
   const samples=input.filter(usable);if(!samples.length)return null;
   const p=prepare(samples,options),out=ctx.createImageData(width,height);
   const blocked=exclude?.samples?.length?prepare(exclude.samples,exclude.options).counts:null;
   for(let pixel=0;pixel<p.counts.length;pixel++){
    if(!p.counts[pixel]||blocked?.[pixel])continue;
    let sum=0,total=0;
    for(let k=0;k<p.counts[pixel];k++){const i=pixel*p.count+k,w=p.weights[i];sum+=w*samples[p.indices[i]].value;total+=w;}
    const color=rgba(sum/total);color[3]=Math.round(color[3]*mask[pixel*4+3]/255);out.data.set(color,pixel*4);
   }
   ctx.putImageData(out,0,0);return {url:canvas.toDataURL('image/png'),coordinates};
  }
  function contains(lon,lat){const [x,y]=xy(lon,lat),i=Math.floor(y)*width+Math.floor(x);return x>=0&&x<width&&y>=0&&y<height&&mask[i*4+3]>0;}
  return {image,contains,coordinates};
 }
 const api={idw,rgba,neighbours,createRenderer,colours,levels};
 if(typeof module!=='undefined')module.exports=api;
 root.PM25IDW=api;
})(typeof window!=='undefined'?window:globalThis);
