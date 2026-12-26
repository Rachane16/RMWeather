'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const {cameraUrl}=require('../assets/lab-observations.js');

test('DDPM views use the provider public JPEG endpoint and supported camera identifiers',()=>{
 const url=new URL(cameraUrl('KRI03-02',123456));
 assert.equal(url.origin,'https://cctv.disaster.go.th');
 assert.equal(url.pathname,'/api/webrtc/public-frame.jpeg');
 assert.equal(url.searchParams.get('src'),'KRI03-02');
 assert.equal(url.searchParams.get('t'),'123456');
 assert.throws(()=>cameraUrl('KRI03-03',123456));
});
