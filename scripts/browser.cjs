const {chromium}=require('playwright');
const assert=require('node:assert/strict');
const {randomUUID}=require('node:crypto');
(async()=>{
 const browser=await chromium.launch();
 try{
   const page=await browser.newPage({viewport:{width:1440,height:1060}});
   const errors=[];
   page.on('pageerror',e=>errors.push(e.message));
   await page.goto('http://127.0.0.1:8776/');
   await page.getByText('FastAPI · Server forecast').waitFor();
   await page.screenshot({path:'screenshots/dashboard.png'});
   await page.getByRole('button',{name:'Compare',exact:true}).click();
   await page.getByText(/Lowest daily volatility/).waitFor();
   await page.setViewportSize({width:420,height:900});
   await page.locator('#pages [data-page=research]').click();
   await page.screenshot({path:'screenshots/research.png',fullPage:true});
   assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
   await page.locator('#pages [data-page=overview]').click();
   const username='test'+randomUUID().slice(0,8),password=randomUUID();
   async function sign(action){
     await page.locator('#account').click();
     await page.locator('#username').fill(username);
     await page.locator('#password').fill(password);
     await page.locator('#credentials button[value='+action+']').click();
     await page.getByText('Sign out',{exact:true}).waitFor()
   }
   await sign('register');
   await page.locator('#star').click();
   await page.locator('#star[aria-pressed=true]').waitFor();
   await page.locator('#account').click();
   await page.locator('#star[aria-pressed=false]').waitFor();
   await sign('login');
   await page.locator('#star[aria-pressed=true]').waitFor();
   assert.deepEqual(errors,[])
 }finally{await browser.close()}
})().catch(e=>{console.error(e);process.exitCode=1});
