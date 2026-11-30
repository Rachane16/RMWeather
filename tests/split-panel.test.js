const {test}=require('node:test'),assert=require('node:assert/strict');
const {radarFrames,reuseFrames,point,windyZoom,dividerPosition}=require('../assets/split-panel.js');
const {buildWindyEmbedURL}=require('../assets/windy-embed.js');
test('comparison takes observed radar only, keeps source timestamps and ignores nowcast',()=>{
 const d={host:'https://tilecache.rainviewer.com',radar:{past:[{time:1200,path:'/v2/radar/1200'},{time:600,path:'/v2/radar/600'},{time:600,path:'/v2/radar/600'},{time:-1,path:'/v2/radar/bad'},{time:1800,path:'https://other.test/data'}],nowcast:[{time:2400,path:'/v2/radar/2400'}]}};
 const before=JSON.stringify(d),frames=radarFrames(d);
 assert.equal(frames.length,2);assert.equal(frames[0].frame_time,'1970-01-01T00:10:00.000Z');assert.equal(frames[1].frame_time,'1970-01-01T00:20:00.000Z');
 assert.equal(frames[0].colour_scheme,'tmd');assert.match(frames[0].tile,/\/2\/0_0\.png$/);assert.equal(JSON.stringify(d),before);
});
test('untrusted hosts, credentials and unsafe cached radar frames cannot enter the comparison',()=>{
 for(const host of ['http://tilecache.rainviewer.com','https://evilrainviewer.com','https://rainviewer.com.other.test','https://secret@tilecache.rainviewer.com'])assert.throws(()=>radarFrames({host,radar:{past:[]}}));
 const source={frame_time:'2026-11-30T00:00:00Z',colour_scheme:'tmd',tile:'https://tilecache.rainviewer.com/v2/radar/123/256/{z}/{x}/{y}/2/0_0.png'};
 const result=reuseFrames([source,{...source,tile:'https://evilrainviewer.com/data'},{...source,frame_time:'bad'},{...source,colour_scheme:'unknown'}]);
 assert.equal(result.length,1);assert.notEqual(result[0],source);result[0].frame_time='changed';assert.equal(source.frame_time,'2026-11-30T00:00:00Z');
});
test('Windy radar shares the reference centre and integer scale without a forecast-wind embed',()=>{
 const p=point(7.0084,460.4767);assert.ok(Math.abs(p.lon-100.4767)<1e-10);assert.throws(()=>point(91,100));assert.throws(()=>point(7,NaN));
 const radar=new URL(buildWindyEmbedURL({point:p,zoom:windyZoom(8),overlay:'radar'})).searchParams;
 assert.equal(radar.get('lat'),'7.00840');assert.equal(radar.get('lon'),'100.47670');assert.equal(radar.get('zoom'),'9');
 assert.equal(radar.get('product'),'radar');assert.equal(windyZoom(8),9);assert.equal(windyZoom(18),11);assert.equal(windyZoom(0),3);
});

test('swipe clips within the shared viewport and retains an accessible handle at both edges',()=>{
 assert.equal(dividerPosition(-10),5);assert.equal(dividerPosition(110),95);assert.equal(dividerPosition(37.5),37.5);
 assert.equal(dividerPosition(NaN),50);assert.equal(dividerPosition(Infinity),50);
});
