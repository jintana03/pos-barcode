const fs=require('fs'),vm=require('vm'),assert=require('assert');
const code=fs.readFileSync(__dirname+'/kitmongkol/pos-offline/cloud-sync-durable.js','utf8');
class Store{constructor(){this.data={}} getItem(k){return this.data[k]??null} setItem(k,v){this.data[k]=String(v)} removeItem(k){delete this.data[k]}}
const a={id:'x',name:'test',sku:'1',category:'c',price:10,stock:0,unit:'u',icon:'i',hidden:false};
function make(){
 const localStorage=new Store(),sent=[];let fail=false,conflict=false;
 localStorage.setItem('pos_products_v1',JSON.stringify([a]));
 const c={Storage:Store,localStorage,document:{body:{dataset:{},appendChild(){}},createElement(){return {style:{},replaceChildren(){},appendChild(){}}},createTextNode:s=>s,addEventListener(){}},setTimeout(){return 1},clearTimeout(){},setInterval(){},confirm:()=>false,products:[a],sales:[],settings:{},console,Date,Math,Map,Set};
 c.window=c;c.addEventListener=()=>{};
 c.posSupabase={hasSession:()=>true,restoreSession:async()=>true,userId:()=>'u',query:async(path,opt={})=>{
 if(path.includes('rpc/')){sent.push(JSON.parse(opt.body));if(fail)throw Error('offline');if(conflict)throw Error('POS_CONFLICT');return{id:'kitmongkol:x',...a,...sent.at(-1).p_product,sync_revision:1};}
 if(path.includes('/products?'))return[{...a,id:'kitmongkol:x',sync_revision:0}];
 return [];
 }};
 vm.createContext(c);vm.runInContext(code,c);
 return{c,sent,setFail:v=>fail=v,setConflict:v=>conflict=v,write:p=>c.localStorage.setItem('pos_products_v1',JSON.stringify(p)),pending:()=>JSON.parse(c.localStorage.getItem('pos_barcode_kitmongkol_sync_v2_pending'))};
}
(async()=>{
 let e=make();assert(e.c.posCloudSync.ready && typeof e.c.posCloudSync.ready.then==='function','startup must self-register');await e.c.posCloudSync.ready;assert.equal(JSON.parse(e.c.localStorage.getItem('pos_barcode_kitmongkol_sync_v2_baseline')).x.sync_revision,0,'startup must actually pull data');assert.equal(e.sent.length,0,'refresh startup must run without a second auth call and must not upload seeds');
 e.write([{...a,price:25}]);e.setFail(true);await e.c.posCloudSync.syncNow();assert.equal(e.pending().x.patch.price,25,'offline edit retained');
 e.setFail(false);await e.c.posCloudSync.syncNow();assert.equal(Object.keys(e.pending()).length,0,'only acknowledged edit removed');
 e=make();await e.c.posCloudSync.ready;e.write([{...a,price:40}]);e.setConflict(true);await e.c.posCloudSync.syncNow();assert.equal(e.pending().x.conflict,true);assert.equal(e.c.products[0].price,40,'conflicting local edit retained');
 e=make();await e.c.posCloudSync.ready;e.write([]);assert(e.pending().x.patch.deleted_at,'deletion queued explicitly');
 console.log('PASS startup without upload, offline queue, server acknowledgement, conflict preservation, explicit deletion');
})().catch(e=>{console.error(e);process.exitCode=1});
