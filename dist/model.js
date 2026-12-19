const mean=a=>a.reduce((s,x)=>s+x,0)/a.length;
function sample(seed,base){
 const rng=()=>((seed=Math.imul(1664525,seed)+1013904223>>>0)/4294967296);
 return Array.from({length:260},(_,i)=>base*=1.0006+.003*Math.sin(i/14)+(rng()-.5)*.038)
}
function parseCSV(raw){
 const lines=raw.trim().split(/\r?\n/),cells=l=>l.split(',').map(x=>x.trim().replace(/^"|"$/g,''));
 const h=cells(lines.shift()).map(x=>x.toLowerCase()),d=h.indexOf('date'),c=h.indexOf('close');
 if(d<0||c<0||lines.length<100||lines.length>5000)throw Error('Use Date,Close headers and 100–5,000 rows.');
 const rows=lines.map(l=>{const a=cells(l),date=a[d],x=Number(a[c]);
 if(!/^\d{4}-\d\d-\d\d$/.test(date)||!isFinite(Date.parse(date))||new Date(date).toISOString().slice(0,10)!==date||!(x>0&&x<1e9))throw Error('Use YYYY-MM-DD dates and positive numeric closes without thousands separators.');
 return [date,x]}).sort((a,b)=>a[0].localeCompare(b[0]));
 if(new Set(rows.map(r=>r[0])).size!==rows.length)throw Error('Duplicate trading dates.');
 return rows
}
function research(p,h){
 const n=p.length,ret=(i,k)=>p[i]/p[i-k]-1;
 function predict(t){
 const feature=i=>[ret(i,5),ret(i,20),ret(i,1)];
 const q=feature(t),a=[];
 for(let i=Math.max(20,t-500);i+h<=t;i++){
 const x=feature(i);a.push([x.reduce((s,v,j)=>s+(v-q[j])**2,0),ret(i+h,h)])}
 return mean(a.sort((a,b)=>a[0]-b[0]).slice(0,15).map(v=>v[1]))
 }
 let hits=0,base=0,count=0,err=0,flat=0;
 for(let i=n-1-h;i>=Math.max(40+h,n-1-120);i-=h){
 const y=ret(i+h,h),f=predict(i);hits+=Math.sign(y)===Math.sign(f);base+=y>0;count++;err+=Math.abs(y-f);flat+=Math.abs(y)}
 return {forecast:predict(n-1),hits,base,count,err:err/count,flat:flat/count}
}
if(typeof module!=='undefined')module.exports={research,sample,parseCSV};
function indicators(p){
 const ema=(a,n)=>{let v=a[0];return a.map(x=>v+=2*(x-v)/(n+1))};
 const slow=ema(p,26),macd=ema(p,12).map((x,i)=>x-slow[i]),signal=ema(macd,9);
 let gain=0,loss=0;
 for(let i=1;i<p.length;i++){
 const d=p[i]-p[i-1],k=Math.min(i,14);
 gain+=(Math.max(0,d)-gain)/k;loss+=(Math.max(0,-d)-loss)/k
 }
 const bands=p.map((_,i)=>{
 if(i<19)return null;
 const a=p.slice(i-19,i+1),mid=mean(a),dev=Math.sqrt(mean(a.map(x=>(x-mid)**2)));
 return [mid-2*dev,mid,mid+2*dev]
 });
 return {rsi:gain+loss?100*gain/(gain+loss):50,macd:macd.at(-1),signal:signal.at(-1),bands}
}
if(typeof module!=='undefined')module.exports.indicators=indicators;
