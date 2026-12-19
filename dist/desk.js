const $=id=>document.getElementById(id),cash=x=>'₹'+x.toLocaleString('en-IN',{minimumFractionDigits:2,maximumFractionDigits:2}),pct=x=>(x>0?'+':'')+(x*100).toFixed(2)+'%',color=x=>x>=0?'up':'down';
let saved=new Set(),onlySaved=false;
const stocks=historyData.assets.map(({rows,...x},i)=>({...x,index:i<2,dates:rows.map(r=>r[0]),p:rows.map(r=>r[4]),rows}));
function go(page){
 document.body.dataset.page=page;
 document.querySelectorAll('#pages button').forEach(b=>b.setAttribute('aria-pressed',b.dataset.page===page));
 if(innerWidth>=920&&page!=='overview')$(page).scrollIntoView({block:'nearest'});
 else window.scrollTo(0,0);
 if(page==='markets')$('find').focus({preventScroll:true});
}
document.querySelectorAll('#pages button').forEach(b=>b.onclick=()=>go(b.dataset.page));
$('import').onclick=()=>$('file').click();
go('overview');
let idx=2,span=63,h=5,m,candles=false,showBands=false;
const format=(x,s)=>s.index?cash(x).slice(1)+' pts':cash(x);
const choose=i=>{idx=i;span=63;render();go("overview")};
const ret=(p,k=1)=>p.at(-1)/p.at(-1-k)-1;
function plot(p,mini=false,dates){
 const w=mini?108:710,height=mini?40:270,low=Math.min(...p),high=Math.max(...p),range=high-low||1;
 const y=v=>10+(height-20)*(high===low?.5:(high-v)/range);
 const line=p.map((v,i)=>(i?'L':'M')+(i*w/(p.length-1)).toFixed(2)+' '+y(v).toFixed(2)).join(' ');
 const ink=p.at(-1)>=p[0]?'#36d7ae':'#ff788c';
 let body='';
 if(!mini){
 body='<defs><linearGradient id="fill" x2="0" y2="1"><stop stop-color="'+ink+'" stop-opacity=".23"/><stop offset="1" stop-color="'+ink+'" stop-opacity="0"/></linearGradient></defs>';
 for(let j=0;j<=4;j++){
 const yy=10+j*62.5,i=Math.round((p.length-1)*j/4);
 body+='<path d="M0 '+yy+'h710" stroke="#32373a" stroke-dasharray="4 5"/><text x="725" y="'+(yy+5)+'">'+(high-j*(high-low)/4).toFixed(2)+'</text><text x="'+(j*170)+'" y="290">'+(dates?dates[i].slice(5):'S'+(stocks[idx].p.length-p.length+i+1))+'</text>'
 }
 body+='<path d="'+line+' L710 270 H0Z" fill="url(#fill)"/><circle cx="710" cy="'+y(p.at(-1))+'" r="5" fill="'+ink+'"/>'
 }
 return '<svg viewBox="0 0 '+(mini?'108 40':'835 303')+'" fill="#a3abb3" font-size="15" role="img" aria-label="Closing price history">'+body+'<path d="'+line+'" stroke="'+ink+'" stroke-width="2.4" fill="none" stroke-linejoin="round"/></svg>'
}
function tabs(id,items,current,fn){
 $(id).replaceChildren(...items.map(([k,t])=>{let b=document.createElement('button');b.textContent=t;b.setAttribute('aria-pressed',k===current);b.className=k===current?'active':'';b.onclick=()=>{fn(k);render()};return b}))
}
function answer(q){
 let s=stocks[idx],p=s.p;
 const daily=p.slice(-21).slice(1).map((v,i)=>v/p.at(i-21)-1);
 let vol=Math.sqrt(mean(daily.map(x=>(x-mean(daily))**2)));
 let a=[];
 if(/trend|summary|momentum|return/i.test(q))a.push('20-session change: '+pct(ret(p,20))+'. The latest close is '+pct(p.at(-1)/mean(p.slice(-20))-1)+' relative to its 20-session average.');
 if(/risk|volatil|summary|drawdown/i.test(q))a.push('Daily volatility is '+pct(vol).replace('+','')+' over 20 sessions. Worst daily move: '+pct(Math.min(...daily))+'.');
 if(/rsi|macd|bollinger/i.test(q)){const b=indicators(p);a.push('RSI (14): '+b.rsi.toFixed(1)+'. MACD: '+b.macd.toFixed(2)+', signal: '+b.signal.toFixed(2)+'. Bollinger low / mid / high: '+b.bands.at(-1).map(v=>v.toFixed(2)).join(' / '))}
 if(/forecast|predict|backtest|model/i.test(q))a.push('The '+h+'-session estimate is '+pct(m.forecast)+'. It got '+m.hits+' of '+m.count+' directions right versus '+m.base+' for always up. Historical fit does not guarantee future performance.');
 if(/compare|rank/i.test(q))a.push(!s.rows?'Imported data has no aligned comparison series.':'Top 5 simulated returns over 20 sessions'+String.fromCharCode(10)+stocks.filter(x=>x.rows&&x.dates.at(-21)===s.dates.at(-21)&&x.dates.at(-1)===s.dates.at(-1)).sort((a,b)=>ret(b.p,20)-ret(a.p,20)).slice(0,5).map(x=>x.symbol+'  '+pct(ret(x.p,20))).join('\n'));
 $('reply').textContent=s.symbol+' · '+(s.rows?'Simulation · '+s.dates.at(-1):'Imported')+'\n'+(a.join('\n')||'Select a stock and ask about trend, risk, forecast or compare. I cannot provide news or trade recommendations.')
}
let requestId=0;
function showResults(){
 $('stats').innerHTML=[['Est. return',pct(m.forecast)],['Direction hits',m.hits+' / '+m.count],['Always up',m.base+' / '+m.count]].map(([a,b],i)=>'<div><small>'+a+'</small><b class="'+(i?'':color(m.forecast))+'">'+b+'</b></div>').join('');
 $('baseline').textContent=h+'-session mean absolute error: '+(100*m.err).toFixed(2)+' pp vs '+(100*m.flat).toFixed(2)+' pp for no change. '+(m.err>=m.flat?'The baseline matched or beat the model.':'The model had lower error on this sample.');
}
function render(){
 const s=stocks[idx],p=s.p,v=p.slice(-span),delta=ret(v,v.length-1);
 $('ticker').replaceChildren(...stocks.map((x,i)=>new Option(x.symbol,i,false,i===idx)));
 $('mode').textContent=(s.rows?'Simulated · ':'CSV · ')+s.dates.at(-1);
 $('price').textContent=format(p.at(-1),s);$('change').className=color(delta);$('change').textContent=(delta>=0?'↗ ':'↘ ')+pct(delta);
 $('window').textContent=({21:'1 month',63:'3 months',126:'6 months',5000:'All dates'})[span];
 $('company').textContent=s.name;
 $('forecastName').textContent=s.symbol+(s.rows?' · Simulation · ':' · CSV · ')+format(p.at(-1),s);
 $('badge').textContent=s.symbol.slice(0,2);
 $('badge').style.setProperty('--tone', (idx*61+100)%360);
 draw(s,v);
 $('caption').textContent=s.dates.slice(-span)[0]+' – '+s.dates.at(-1);
 $('source').hidden=!s.url;if(s.url)$('source').href=s.url;
 tabs('period',[[21,'1M'],[63,'3M'],[126,'6M'],[5000,'All']].filter(([k])=>k<=p.length||k===5000),span,k=>span=k);
 tabs('horizon',[[1,'1D'],[5,'5D'],[20,'20D']],h,k=>h=k);
 m=research(p,h);
 showResults();
 const serial=++requestId;
 if(window.marketAPI && s.rows){
   $('backend').textContent='Checking API…';
   fetch('/api/forecast/'+encodeURIComponent(s.symbol)+'?horizon='+h).then(async r=>{
     if(!r.ok)throw Error();
     const result=await r.json();
     if(serial!==requestId)return;
     if(result.as_of!==s.dates.at(-1)||result.symbol!==s.symbol||result.horizon!==h)throw Error();
     m=result;showResults();
     $('backend').textContent='FastAPI · '+(r.headers.get('X-Cache')==='HIT'?'Cached forecast':'Server forecast');
   }).catch(()=>{if(serial===requestId)$('backend').textContent='API unavailable · Browser forecast'})
 }else $('backend').textContent='Browser forecast';
 explorer();indices();window.updateStar?.();
 resetResearch()
}
$('ticker').onchange=e=>{idx=+e.target.value;span=63;render();go("overview")};
for(let q of ['Trend','RSI','Risk','Forecast','Compare']){let b=document.createElement('button');b.className='hint';b.textContent=q;b.onclick=()=>askResearch(q,false);$('ideas').append(b)}
document.querySelector('#research form').onsubmit=e=>{e.preventDefault();askResearch($('ask').value,true);$('ask').value=''};
$('file').onchange=async e=>{let f=e.target.files[0];if(!f)return;try{if(f.size>2000000)throw Error('Maximum size is 2 MB.');let rows=parseCSV(await f.text());stocks[historyData.assets.length]={symbol:'CSV',name:f.name,dates:rows.map(r=>r[0]),p:rows.map(r=>r[1])};idx=historyData.assets.length;span=63;$('notice').textContent='';render();go('overview')}catch(err){$('notice').textContent=err.message}e.target.value=''};
function explorer(){
 const q=$('find').value.trim().toLowerCase();
 const buttons=[];
 stocks.forEach((s,i)=>{
 if(onlySaved&&!saved.has(s.symbol))return;
 if(!(s.symbol+' '+s.name).toLowerCase().includes(q))return;
 const b=document.createElement('button');b.className='stock '+(idx===i?'active':'');
 b.innerHTML='<span><b>'+s.symbol+'</b><br><small>'+(s.index?'Demo index':s.rows?'Simulated':'Imported')+'</small></span>'+plot(s.p.slice(-25),true)+'<span>'+format(s.p.at(-1),s)+'<br><small class="'+color(ret(s.p))+'">'+pct(ret(s.p))+'</small></span>';
 b.onclick=()=>choose(i);buttons.push(b)
 });
 $('list').replaceChildren(...buttons);if(!buttons.length)$('list').textContent=onlySaved?'No saved matches. Select a symbol and tap its star.':'No match in this snapshot. Import a CSV to study another symbol.'
}
$('find').oninput=explorer;
function indices(){
 $('indices').replaceChildren(...stocks.slice(0,2).map((s,i)=>{
 const b=document.createElement('button');
 b.innerHTML='<b>'+s.symbol+'</b>'+format(s.p.at(-1),s)+'<span class="'+color(ret(s.p))+'">'+pct(ret(s.p))+'</span> <small> · '+s.dates.at(-1)+'</small>';b.onclick=()=>choose(i);return b
 }));
}
function draw(s,v){
 const t=indicators(s.p),bands=t.bands.slice(-span),n=v.length,rows=s.rows?.slice(-span),cand=rows&&candles,dates=s.dates.slice(-span);
 tabs('style',rows?[[true,'Candles'],[false,'Line']]:[[false,'Line']],!!cand,k=>candles=k);
 $('band').className=showBands?'active':'';$('band').setAttribute('aria-pressed',showBands);
 const values=cand?rows.flatMap(r=>[r[2],r[3]]):v.slice();
 if(showBands)values.push(...bands.filter(Boolean).flat());
 const lo=Math.min(...values),hi=Math.max(...values),Y=a=>hi===lo?135:10+250*(hi-a)/(hi-lo),X=i=>(i+.5)*710/n;
 let body='';
 for(let j=0;j<5;j++){
 const y=10+62.5*j;
 const date=dates[Math.round((n-1)*j/4)];
 const label=new Date(date+'T00:00:00').toLocaleDateString('en-GB',span===5000?{month:'short',year:'2-digit'}:{day:'numeric',month:'short'});
 body+='<path stroke="#283445" stroke-dasharray="5 6" d="M0 '+y+'h710"/><text x="830" text-anchor="end" y="'+(y+7)+'">'+(hi-j*(hi-lo)/4).toLocaleString('en-IN',{maximumFractionDigits:1})+'</text><text x="'+(j*166)+'" text-anchor="'+(j===0?'start':j===4?'end':'middle')+'" y="298">'+label+'</text>'
 }
 if(!cand){
 const points=v.map((a,i)=>X(i)+','+Y(a)).join(' ');
 body+='<defs><linearGradient id="area" x1="0" y1="0" x2="0" y2="1"><stop stop-color="#518dff" stop-opacity=".42"/><stop offset="1" stop-color="#477cff" stop-opacity=".015"/></linearGradient></defs><polygon points="'+X(0)+',268 '+points+' '+X(n-1)+',268" fill="url(#area)"/>'
 }
 function line(data,ink,width){
 const points=data.map((a,i)=>a==null?'':X(i)+','+Y(a)).join(' ');
 body+='<polyline fill="none" stroke="'+ink+'" stroke-linejoin="round" stroke-width="'+width+'" points="'+points+'"/>'
 }
 if(showBands)[0,1,2].forEach(j=>line(bands.map(r=>r?.[j]),j===1?'#f2c07c':'#88aef8',1.6));
 if(cand)rows.forEach((r,i)=>{
 const [,o,high,low,c]=r,x=X(i),ink=c>=o?'#36d7ae':'#ff788c',w=Math.max(1,460/n);
 body+='<path stroke="'+ink+'" d="M'+x+' '+Y(high)+'V'+Y(low)+'"/><rect fill="'+ink+'" x="'+(x-w/2)+'" y="'+Math.min(Y(o),Y(c))+'" width="'+w+'" height="'+Math.max(1,Math.abs(Y(c)-Y(o)))+'"/>'
 });else{
 line(v,'#699eff',4);
 body+='<circle cx="'+X(n-1)+'" cy="'+Y(v.at(-1))+'" r="8" fill="#7eadff" stroke="#152540" stroke-width="3"/>'
 }
 $('chart').innerHTML='<svg viewBox="0 0 835 303" role="img" aria-label="Historical '+(cand?'candlestick':'line')+' chart" fill="#99a9bf" font-size="20">'+body+'<path id="guide" stroke="#87929c" stroke-dasharray="3 4"/></svg>';
 function focus(i){
 $('pointer').textContent=dates[i]+'  ·  '+(rows?rows[i].slice(1).map((x,j)=>'OHLC'[j]+' '+x.toFixed(2)).join('   '):'Close '+v[i].toFixed(2));
 $('guide').setAttribute('d','M'+X(i)+' 2V265')
 }
 $('chart').onpointermove=e=>{const b=$('chart').getBoundingClientRect();focus(Math.max(0,Math.min(n-1,Math.floor((e.clientX-b.left)/b.width*835/710*n))))};
 $('chart').onpointerleave=()=>focus(n-1);focus(n-1);
 $('tech').innerHTML=[['RSI · 14',t.rsi.toFixed(1)],['MACD / Signal',t.macd.toFixed(2)+' / '+t.signal.toFixed(2)],['Bands · 20, 2σ',t.bands.at(-1).filter((_,i)=>i!==1).map(x=>x.toFixed(1)).join(' – ')]].map(([a,b])=>'<div><small>'+a+'</small><b>'+b+'</b></div>').join('')
}
$('band').onclick=()=>{showBands=!showBands;render()};
let researchId=0,reportKey='';
function resetResearch(){
 const key=idx+'-'+h; if(reportKey===key&&stocks[idx].rows)return; reportKey=key;
 researchId++;
 const supported=window.marketAPI && stocks[idx].rows;
 $('researchTools').hidden=!supported;
 $('engine').textContent=supported?'LangGraph · Ready for research':'Local analysis · Rule-based';
 $('ask').placeholder=supported?'Compare CED-X and Orbit Glass':'Ask about trend or risk';
 $('evidence').replaceChildren();
 answer('summary')
}
async function askResearch(q,free){
 const s=stocks[idx],id=++researchId;
 if(!window.marketAPI||!s.rows){answer(q);return}
 const use=free&&$('llm').checked;
 $('engine').textContent=use?'Routing with local Qwen…':'Running LangGraph…';
 $('reply').textContent=q;
 $('evidence').replaceChildren();
 try{
  const r=await fetch('/api/research',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({symbol:s.symbol,question:q,horizon:h,use_model:use})});
  const data=await r.json();
  if(id!==researchId)return;
  if(!r.ok){
   $('engine').textContent='Research unavailable';
   $('reply').textContent=typeof data.detail==='string'?data.detail:'Check your question and selected symbol.';return
  }
  $('engine').textContent='LangGraph · '+data.engine+' · '+data.tasks.join(' + ');
  $('reply').textContent=data.text;
  for(const [i,item] of data.sources.entries()){
   const a=document.createElement('a');a.href='/api/history/'+encodeURIComponent(item.symbol);a.target='_blank';a.rel='noopener';
   a.textContent='['+(i+1)+'] '+item.symbol+' prices ↗';$('evidence').append(a)
  }
 }catch{
  if(id===researchId){$('engine').textContent='Research API unavailable';$('reply').textContent='Try again or use the chart and backtest above.'}
 }
}
render();
