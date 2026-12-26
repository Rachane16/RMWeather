'use strict';

const LabObservationMap = (() => {
 const colors=['#60c8ed','#6fc55a','#f2cb4f','#ee8d39','#d95152'];
 const airScale=['step',['number',['get','pm25'],-1],'#b8c2c6',0,colors[0],15.1,colors[1],25.1,colors[2],37.6,colors[3],75.1,colors[4]];
 const sourceIds=['lab-provinces','lab-province-pins','lab-air-stations'];
 const layers=['lab-province-fill','lab-province-border','lab-province-pin','lab-air-station'];
 const interactive=['lab-air-station','lab-province-pin'];
 const collection=features=>({type:'FeatureCollection',features});
 const point=(coordinates,properties)=>({type:'Feature',geometry:{type:'Point',coordinates},properties});
 const coordinatesOk=([longitude,latitude])=>Number.isFinite(longitude)&&Number.isFinite(latitude)&&
  longitude>=97&&longitude<=107&&latitude>=5&&latitude<=21;
 const validMeasure=value=>Number.isFinite(value)&&value>=0?value:null;
 const airColor=amount=>validMeasure(amount)===null?'#b8c2c6':colors[[15.1,25.1,37.6,75.1].filter(edge=>amount>=edge).length];

 function provinceFeatures(boundaries, data) {
  const values=new Map(data.map(row=>[String(row.provinceId),row]));
  const polygons=[], pins=[];
  for(const feature of boundaries?.features||[]){
   const {provinceId,point:location}=feature.properties||{};
   if(!/^\d{2}$/.test(provinceId)||!Array.isArray(location)||!coordinatesOk(location)||
      !['Polygon','MultiPolygon'].includes(feature.geometry?.type))continue;
   const row=values.get(provinceId);
   const properties={provinceId,pm25:validMeasure(row?.currentValue),kind:'province'};
   polygons.push({...feature,properties});
   pins.push(point(location,properties));
  }
  return {polygons,pins};
 }

 function airStationPoints(stations) {
  return stations.filter(row=>row.stationID&&coordinatesOk([row.long,row.lat])).map(row=>
   point([row.long,row.lat],{kind:'airStation',stationId:row.stationID,pm25:validMeasure(row.pm25)}));
 }

 function create(map,onSelect) {
  let air=null,styleReady=map.isStyleLoaded();
  function source(id,features,attribution) {
   const data=collection(features),existing=map.getSource(id);
   if(existing)existing.setData(data);
   else map.addSource(id,{type:'geojson',data,attribution});
  }
  function add(spec,before) {
   if(!map.getLayer(spec.id))map.addLayer(spec,before);
  }
  function draw(){
   if(!styleReady)return;
   const placeBelowLabels=map.getStyle()?.layers.find(layer=>layer.type==='symbol')?.id;
   if(air){
    source('lab-provinces',air.polygons,
     '<a href="https://www.geoboundaries.org/">geoBoundaries</a> · <a href="https://www.openstreetmap.org/copyright">© OpenStreetMap contributors, ODbL</a>');
    source('lab-province-pins',air.pins,'<a href="https://air.gistda.or.th/">GISTDA</a>');
    source('lab-air-stations',air.stations,'<a href="https://air4thai.pcd.go.th/">Air4Thai</a>');
    add({id:'lab-province-fill',type:'fill',source:'lab-provinces',
     paint:{'fill-color':airScale,'fill-opacity':0.62}},placeBelowLabels);
    add({id:'lab-province-border',type:'line',source:'lab-provinces',
     paint:{'line-color':'#536d6f','line-width':0.7,'line-opacity':0.75}},placeBelowLabels);
    add({id:'lab-province-pin',type:'circle',source:'lab-province-pins',
     paint:{'circle-radius':['interpolate',['linear'],['zoom'],4,3.4,8,5],
      'circle-color':'#fff','circle-stroke-color':'#365758','circle-stroke-width':1.2}});
    add({id:'lab-air-station',type:'circle',source:'lab-air-stations',minzoom:5.7,
     paint:{'circle-radius':['interpolate',['linear'],['zoom'],5.7,4,9,6],
      'circle-color':airScale,'circle-stroke-color':'#14525b','circle-stroke-width':1.5}});
   }
  }
  function clear() {
   air=null;
   for(const id of [...layers].reverse())if(map.getLayer(id))map.removeLayer(id);
   for(const id of sourceIds)if(map.getSource(id))map.removeSource(id);
  }
  function select(coordinate) {
   const targets=interactive.filter(id=>map.getLayer(id));
   if(!targets.length)return false;
   const screen=map.project([coordinate.lng,coordinate.lat]);
   const range=6;
   const features=map.queryRenderedFeatures([[screen.x-range,screen.y-range],[screen.x+range,screen.y+range]],{layers:targets});
   for(const layer of targets){
    const match=features.find(feature=>feature.layer.id===layer);
    if(match){onSelect(match.properties);return true;}
   }
   return false;
  }
  map.on('style.load',()=>{styleReady=true;draw();});
  return {
   setAir(boundaries,data,stations){air={...provinceFeatures(boundaries,data),stations:airStationPoints(stations)};draw();},
   select,clear
  };
 }

 return Object.freeze({create,colors,airColor,provinceFeatures,airStationPoints});
})();

if(typeof module!=='undefined')module.exports=LabObservationMap;
