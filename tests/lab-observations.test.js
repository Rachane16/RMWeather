'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const {cameraUrl}=require('../assets/lab-observations.js');
const {provinceFeatures,airStationPoints}=require('../assets/lab-observation-map.js');
const {readFileSync}=require('node:fs');
const path=require('node:path');

test('DDPM views use the provider public JPEG endpoint and supported camera identifiers',()=>{
 const url=new URL(cameraUrl('KRI03-02',123456));
 assert.equal(url.origin,'https://cctv.disaster.go.th');
 assert.equal(url.pathname,'/api/webrtc/public-frame.jpeg');
 assert.equal(url.searchParams.get('src'),'KRI03-02');
 assert.equal(url.searchParams.get('t'),'123456');
 assert.throws(()=>cameraUrl('KRI03-03',123456));
});

test('province layers cover 77 regions with reference pins separate from measured station locations',()=>{
 const shape=JSON.parse(readFileSync(path.join(__dirname,'../data/lab-thailand-provinces.geojson')));
 const {polygons,pins}=provinceFeatures(shape,[{provinceId:'90',currentValue:0}]);
 assert.equal(polygons.length,77);
 assert.equal(pins.length,77);
 assert.equal(new Set(pins.map(pin=>pin.properties.provinceId)).size,77);
 assert.equal(pins.find(pin=>pin.properties.provinceId==='90').properties.pm25,0);
 assert.equal(pins.find(pin=>pin.properties.provinceId==='93').properties.pm25,null);
 const stations=airStationPoints([{stationID:'valid',long:100.5,lat:7.2,pm25:18},{stationID:'invalid',long:0,lat:0,pm25:18}]);
 assert.deepEqual(stations.map(station=>station.properties.kind),['airStation']);
});
