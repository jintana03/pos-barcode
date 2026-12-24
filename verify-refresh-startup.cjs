const fs=require('fs'),vm=require('vm'),assert=require('assert');
const base=__dirname;
class Store {constructor(){this.d={}} getItem(k){return this.d[k]??null} setItem(k,v){this.d[k]=String(v)} removeItem(k){delete this.d[k]}}
function setup(shop,fetcher){
 const sessionStorage=new Store(),localStorage=new Store(),timers=new Map();let i=0;
 sessionStorage.setItem('pos_supabase_session_v1',JSON.stringify({access_token:'old',refresh_token:'refresh',expires_at:1,user:{id:'user'}}));
 const ctx={window:null,sessionStorage,localStorage,Date,JSON,Error,Boolean,Number,String,AbortController,fetch:fetcher,setTimeout(fn){timers.set(++i,fn);return i},clearTimeout(id){timers.delete(id)}};
 ctx.window=ctx;vm.createContext(ctx);
 vm.runInContext(fs.readFileSync(base+'/'+shop+'/pos-offline/supabase-client-durable.js','utf8'),ctx);
 return {ctx,timers,stored:()=>JSON.parse(sessionStorage.getItem('pos_supabase_session_v1'))};
}
const response=data=>({ok:true,text:async()=>JSON.stringify(data)});
(async()=>{
 for(const shop of ['kitpaisan','kitmongkol']){
  let calls=0,finish;
  let e=setup(shop,()=>{calls++;return new Promise(r=>{finish=r})});
  const first=e.ctx.posSupabase.restoreSession(),second=e.ctx.posSupabase.restoreSession();
  assert.strictEqual(first,second,'refresh must share one request');assert.equal(calls,1);
  finish(response({access_token:'new',refresh_token:'new-refresh',expires_in:3600,user:{id:'user'}}));
  assert(await first);assert(await second);assert.equal(e.stored().access_token,'new');assert.equal(e.timers.size,0);
  e=setup(shop,(_,options)=>new Promise((resolve,reject)=>{options.signal.addEventListener('abort',()=>reject(Object.assign(Error('abort'),{name:'AbortError'})))}));
  const expired=e.ctx.posSupabase.restoreSession();[...e.timers.values()][0]();
  assert.equal(await expired,false);assert.equal(e.stored().refresh_token,'refresh','timeout retains recoverable session');assert.equal(e.timers.size,0);
  e=setup(shop,async()=>({ok:false,status:400,text:async()=>JSON.stringify({message:'Invalid refresh token'})}));
  assert.equal(await e.ctx.posSupabase.restoreSession(),false);assert.equal(e.stored(),null,'invalid session must be cleared');
 }
 console.log('PASS both shops: single refresh request, bounded network wait, token retention on timeout, invalid token handling');
})().catch(e=>{console.error(e);process.exitCode=1});

