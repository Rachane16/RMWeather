const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs');
const A=require('../assets/air-quality.js'),S=require('../assets/smoke-layer.js');
test('the two Air4Thai periods remain separate and the public toggle is off by default',()=>{
 const html=fs.readFileSync(require.resolve('../index.html'),'utf8');
 assert.match(html,/id="air4thai-24h"[^>]*role="switch"/);assert.doesNotMatch(html,/id="air4thai-24h"[^>]*checked/);
 const js=fs.readFileSync(require.resolve('../assets/air-quality.js'),'utf8');assert.match(js,/let use24h=false/);assert.match(js,/use24h\?stationField\(stations,hourly,'auto'\):combinedHourly/);assert.match(js,/hidden=handheld\(\)\|\|!enabled.air4thai/);
});
test('regional smoke coverage is reported only when the actual manifest bounds contain the countries',()=>{
 assert.equal(S.coverage({meteorological_coverage:{bounds:[90,0,112,26]}}).complete,false);
 assert.equal(S.coverage({coverage:{bounds:[90,-12,142,26]}}).complete,true);
 assert.equal(S.coverage({coverage:{bounds:[142,26,90,-12]}}).complete,false);
});
