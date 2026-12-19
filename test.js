const {sample,research,parseCSV}=require('./dist/model'),assert=require('node:assert/strict');
const p=sample(31,1320);
for(const h of [1,5,20]){
 const m=research(p,h);let err=0,hits=0;
 for(let t=p.length-1-h;t>=p.length-121;t-=h){
 const f=research(p.slice(0,t+1),h).forecast,y=p[t+h]/p[t]-1;
 err+=Math.abs(y-f);hits+=Math.sign(f)===Math.sign(y)}
 assert.equal(hits,m.hits);assert.equal(err/m.count,m.err);
 assert.equal(research(Array(100).fill(10),h).forecast,0)
}
const csv='Date,Close\n'+p.map((x,i)=>new Date(2020,0,i+2).toISOString().slice(0,10)+','+x).reverse().join('\n');
assert.equal(parseCSV(csv)[0][1],p[0]);assert.throws(()=>parseCSV(csv.replace(/,\d+\./,',-1.')));assert.throws(()=>parseCSV(csv+'\n'+csv.split('\n')[1]));
console.log('Walk-forward, flat prices, CSV sorting, negative prices and duplicate date checks passed')
const {indicators}=require('./dist/model');
assert.equal(indicators(Array(100).fill(5)).rsi,50);
assert.equal(indicators(Array.from({length:100},(_,i)=>i)).rsi,100);
const dataset=JSON.parse(require('fs').readFileSync('dist/synthetic.js','utf8').trim().slice('const historyData='.length,-1));
assert.equal(dataset.assets.length,22);
for(const s of dataset.assets){
 const prices=s.rows.map(r=>r[4]);
 s.rows.forEach(([d,o,h,l,c],i)=>{assert(h>=Math.max(o,c)&&l<=Math.min(o,c)&&l>0);if(i)assert(d>s.rows[i-1][0])});
 assert(indicators(prices).bands.at(-1).every(Number.isFinite));
 for(const k of [1,5,20])assert(Number.isFinite(research(prices,k).forecast))
}
console.log('22 simulated series and 66 forecasts checked');
