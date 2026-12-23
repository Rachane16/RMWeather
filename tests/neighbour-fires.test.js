const {test}=require('node:test'),assert=require('node:assert/strict'),A=require('../assets/air-quality.js');
test('neighbour hotspots use an independent country-qualified daily/half-day selection and smaller dots',()=>{
 const day='2026-12-24',now=Date.parse(day+'T10:00:00Z');
 const point=(id,time,code,inside)=>({type:'Feature',geometry:{type:'Point',coordinates:[102,17]},properties:{id,country_code:code,inside_thailand:inside,acquired_utc:time,thai_date:day}});
 const thai=point('thai',day+'T01:00:00Z',undefined,true),la=point('la',day+'T02:00:00Z','LA',false),kh=point('kh',day+'T06:00:00Z','KH',false);
 const fire={status:'available',quantity:'active_fire_detections',time_zone:'Asia/Bangkok',days:[{date:day,national_count:1,generated_at_utc:day+'T09:00:00Z',features:[thai]}],neighbour_days:[{date:day,neighbour_count:2,generated_at_utc:day+'T09:00:00Z',features:[la,kh]}]};
 const data=A.validate({schema_version:2,mock:false,fire});
 assert.deepEqual(A.fireSelection(data,now,'day',now).features,[thai]);
 assert.deepEqual(A.fireSelection(data,now,'day',now,true).features,[la,kh]);
 assert.deepEqual(A.fireSelection(data,now,'half-day',now,true).features,[kh]);
 for(const mobile of [false,true])assert.ok(A.markerRadii(false,mobile,true).every((r,i)=>r<A.markerRadii(false,mobile)[i]));
 const invalid=structuredClone(data);invalid.fire.neighbour_days[0].features[0].properties.country_code='VN';assert.throws(()=>A.validate(invalid));
 assert.match(A.hotspotHTML({lat:17,lng:102},la.properties),/ลาว/);
});
