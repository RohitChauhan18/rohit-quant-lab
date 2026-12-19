(() => {
 let user='';
 const key='rohit-quant-lab:watch:v1';
 const box=$('loginBox');
 async function apiCall(path,method='GET',body){
   const response=await fetch('/api/'+path,{method,headers:{'X-Quant-Lab':'1','Content-Type':'application/json'},body:body?JSON.stringify(body):undefined});
   const data=await response.json();
   if(!response.ok){
     if(response.status===401&&user)profile(null);
     throw Error(typeof data.detail==='string'?data.detail:'Check your username and password.');
   }
   return data;
 }
 function profile(data){
   user=data?.username||'';
   let local=[];
   try{local=JSON.parse(localStorage.getItem(key)||'[]')}catch{}
   saved=new Set(data?.symbols||(Array.isArray(local)?local:[]));
   $('account').textContent=user?'Sign out':'Sign in';
   $('scope').textContent=user?'Saved for '+user:'This browser';
   updateStar();explorer()
 }
 window.updateStar=()=>{
   const s=stocks[idx],on=saved.has(s.symbol);
   $('star').hidden=!s.rows;
   $('star').textContent=on?'★':'☆';
   $('star').title=on?'Remove from watchlist':'Save to watchlist';
   $('star').setAttribute('aria-label',$('star').title);
   $('star').setAttribute('aria-pressed',String(on));
   $('watchfilter').textContent='Saved ('+saved.size+')'
 };
 $('watchfilter').onclick=()=>{
   onlySaved=!onlySaved;
   $('watchfilter').setAttribute('aria-pressed',String(onlySaved));explorer()
 };
 $('star').onclick=async()=>{
   const s=stocks[idx].symbol,remove=saved.has(s);
   $('star').disabled=true;
   try{
     if(user)profile(await apiCall('watchlist/'+encodeURIComponent(s),remove?'DELETE':'PUT'));
     else{
       const next=new Set(saved);remove?next.delete(s):next.add(s);
       localStorage.setItem(key,JSON.stringify([...next]));profile(null)
     }
     $('notice').textContent=''
   }catch(e){$('notice').textContent=e.message}
   finally{$('star').disabled=false}
 };
 $('account').hidden=!window.marketAPI;
 $('account').onclick=async()=>{
   if(!user){$('authError').textContent='';box.showModal();return}
   try{await apiCall('session','DELETE');profile(null)}catch(e){$('notice').textContent=e.message}
 };
 $('dismiss').onclick=()=>box.close();
 box.onclose=()=>$('credentials').reset();
 $('credentials').onsubmit=async e=>{
   e.preventDefault();
   try{
     profile(await apiCall('account/'+(e.submitter?.value||'login'),'POST',{username:$('username').value,password:$('password').value}));
     box.close()
   }catch(err){$('authError').textContent=err.message}
 };
 profile(null);
 if(window.marketAPI)apiCall('watchlist').then(profile).catch(()=>{});
})();
