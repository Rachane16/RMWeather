const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs');
const A=require('../assets/air-quality.js'),{catalogueRank}=require('../assets/catalogue-workspace.js');
test('compact presentation covers small web viewports and Android app landscape without changing desktop',()=>{
 assert.equal(A.handheldLayout({width:390,userAgent:'Desktop'}),true);
 assert.equal(A.handheldLayout({width:1200,userAgent:'RMWeatherAndroid/1.4'}),true);
 assert.equal(A.handheldLayout({width:900,userAgent:'Android'}),true);
 assert.equal(A.handheldLayout({width:1440,userAgent:'Desktop'}),false);
 assert.deepEqual(A.markerRadii(true,false),[5,8]);assert.deepEqual(A.markerRadii(true,true),[4,7]);assert.deepEqual(A.markerRadii(false,false),[2.5,5.5]);
});
test('mobile IDW inspection keeps secondary measurements inside a closed disclosure',()=>{
 const d={source:'Air4Thai',value:12,time:'2026-12-22T12:00:00Z',period:'เฉลี่ย 24 ชม.',count:8,nearest:{nameTH:'สถานีใกล้',pm25:10,distance:1,observed_at_utc:'2026-12-22T12:00:00Z'}};
 const mobile=A.estimateHTML({lat:12,lng:100},{...d,compact:true});
 assert.match(mobile,/Air4Thai · IDW/);assert.match(mobile,/<details class="air-reading-more"><summary>แสดงเพิ่มเติม<\/summary>[\s\S]*12\.0000[\s\S]*สถานีใกล้[\s\S]*<\/details>/);
 assert.doesNotMatch(mobile,/<details[^>]*\bopen\b/);
 const desktop=A.estimateHTML({lat:12,lng:100},d);assert.doesNotMatch(desktop,/<details/);assert.match(desktop,/สถานีใกล้/);
});
test('mobile unified catalogue order is explicit and removed IDW switches stay absent',()=>{
 assert.deepEqual([['data','ฝนและลม'],['air','คุณภาพอากาศและจุดความร้อน'],['model','แบบจำลอง'],['data','ภาพเรดาร์'],['data','กล้องและสถานีตรวจวัด (สงขลา)'],['data','ข้อมูลทั่วประเทศ']].map(([g,t])=>catalogueRank(g,t)),[0,1,2,3,4,5]);
 const html=fs.readFileSync(require.resolve('../index.html'),'utf8');assert.doesNotMatch(html,/id="air-station-(surface|badges)"/);assert.match(html,/รายชั่วโมงล่าสุดไม่เกิน 24 ชม. · พื้นสี IDW/);
});
