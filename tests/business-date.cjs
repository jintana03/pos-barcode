/* No network: executes actual checkout/report/sync functions with in-memory stores. */
const fs=require('node:fs'),path=require('node:path'),vm=require('node:vm'),assert=require('node:assert/strict');
const root=process.argv[2]?path.resolve(process.argv[2]):fs.existsSync(path.join(__dirname,'upstream'))?path.join(__dirname,'upstream'):path.resolve(__dirname,'..');
const read=p=>fs.readFileSync(path.join(root,p),'utf8');
let checks=0;const ok=(value,msg)=>{assert.ok(value,msg);checks++};
function context(instant){
 let clock=instant,advance=0;const NativeDate=Date,events={},nodes=new Map();
 class ClockDate extends NativeDate{constructor(...args){super(...(args.length?args:[clock]));if(!args.length)clock+=advance;}static now(){return new NativeDate(clock).getTime();}}
 class Store{constructor(){this.data={}}getItem(k){return this.data[k]??null}setItem(k,v){this.data[k]=String(v)}removeItem(k){delete this.data[k]}}
 const node=()=>({textContent:'',value:'1000',disabled:false,classList:{contains:()=>true,add(){},remove(){}},appendChild(){},replaceChildren(){},style:{}});
 const get=s=>{if(!nodes.has(s))nodes.set(s,node());return nodes.get(s)};
 const c={Date:ClockDate,Intl,console,Map,Set,Math,JSON,Number,String,Storage:Store,localStorage:new Store(),navigator:{onLine:false},
  document:{body:{classList:{contains:()=>true},dataset:{}},getElementById:id=>get('#'+id),querySelector:get,addEventListener:(k,fn)=>events[k]=fn,createElement:node,createTextNode:s=>s},
  setInterval:fn=>{events.tick=fn},setTimeout(){},clearTimeout(){},addEventListener:(k,fn)=>events[k]=fn};
 c.window=c;c.$=get;c.$$=()=>[];c.money=n=>'฿'+Number(n).toFixed(2);
 c.products=[{id:'p1',name:'fixture',sku:'123',price:10,stock:20,unit:'ชิ้น'}];c.cart=[{id:'p1',qty:2}];c.sales=[{number:'INV-20261230-001',date:'2026-12-30T16:59:00.000Z',items:[],total:1}];c.settings={};
 c.STORAGE={products:'pos_products_v1',sales:'pos_sales_v1',settings:'pos_settings_v1'};
 c.save=(k,v)=>c.localStorage.setItem(k,JSON.stringify(v));
 c.selectedPayment='โอนเงิน';c.currentSubtotal=()=>20;c.currentDiscountPercent=()=>0;c.currentDiscount=()=>0;c.discountInput={value:''};
 c.posSupabase={hasSession:()=>true,userId:()=>'fixture'};
 c.posBill={items:()=>c.cart.map(i=>({...c.products.find(p=>p.id===i.id),qty:i.qty})),subtotal:()=>20,valid:()=>true,round:n=>Math.round(n*100)/100};
 for(const n of ['renderProducts','renderCategories','renderCart','renderReports','renderReceipt','openModal','closeModal','renderSettings'])c[n]=()=>{};
 vm.createContext(c);
 return {c,get,events,set:(v,step=0)=>{clock=Date.parse(v);advance=step}};
}
function take(source,start,end){const a=source.indexOf(start);assert(a>=0,start);const b=source.indexOf(end,a);assert(b>a,end);return source.slice(a,b);}
(async()=>{
for(const tz of ['UTC','Asia/Bangkok','America/Los_Angeles']){
 process.env.TZ=tz;
 for(const shop of ['kitpaisan','kitmongkol']){
  const helper=read(shop+'/pos-offline/pos-time.js');
  const e=context(Date.parse('2026-12-31T16:59:59.999Z'));vm.runInContext(helper,e.c);
  for(const [instant,key] of [
   ['2026-12-31T16:59:59.999Z','20261231'],['2026-12-31T17:00:00.000Z','20270101'],
   ['2026-12-31T17:01:00.000Z','20270101'],['2027-01-31T17:00:00.000Z','20270201'],
   ['2028-02-28T17:00:00.000Z','20280229'],['2028-02-29T17:00:00.000Z','20280301']]){
    ok(e.c.posTime.dayKey(instant)===key,tz+' day/year/leap boundary '+instant);
  }
  const files=['app-durable.js','app.js','app-kitpaisan.js'].filter(f=>fs.existsSync(path.join(root,shop,'pos-offline',f)));
  const historyPath=path.join(root,shop,'pos-offline/receipt-history-support.js');
  if(fs.existsSync(historyPath)){
    const history=fs.readFileSync(historyPath,'utf8');
    vm.runInContext(take(history,'function saleListForToday()','function findSale('),e.c);
    e.set('2026-12-31T17:01:00Z');
    e.c.sales=[{number:'INV-20261231-001',date:'2026-12-31T17:00:00Z'},{number:'INV-20261231-002',date:'2026-12-31T16:59:59Z'}];
    ok(e.c.saleListForToday().length===1&&e.c.saleListForToday()[0].number==='INV-20261231-001','Receipt actions match Bangkok report rows, preserving historic number');
    e.c.sales=[{number:'INV-20261230-001',date:'2026-12-30T16:59:00.000Z',items:[],total:1}];
  }
  for(const file of files){
   const src=read(shop+'/pos-offline/'+file);
   const confirm=take(src,'function confirmPayment()','function renderReceipt');
   const report=take(src,'function renderReports()','function openModal');
   for(const variant of [file,...(file===files[0]?['discount-support.js',...(fs.existsSync(path.join(root,shop,'pos-offline/discount-kitpaisan.js'))?['discount-kitpaisan.js']:[])]:[])]){
    const t=context(Date.parse('2026-12-31T17:01:00Z'));vm.runInContext(helper,t.c);
    t.set('2026-12-31T17:01:00Z');
    if(variant.startsWith('discount')){
     const discount=read(shop+'/pos-offline/'+variant);
     const marker="document.querySelector('#confirmPaymentBtn').onclick = function () {";
     const body=discount.slice(discount.indexOf(marker)+marker.length,discount.lastIndexOf('  };'));
     assert(discount.includes(marker));
     vm.runInContext('(function(){'+body+'})()',t.c);
    }else{vm.runInContext(confirm,t.c);t.c.confirmPayment();}
    const sale=t.c.sales[0],old=t.c.sales[1];
    ok(sale.number==='INV-20270101-002',shop+'/'+variant+' Bangkok number');
    ok(sale.date==='2026-12-31T17:01:00.000Z','Timestamp remains actual UTC');
    ok(old.number==='INV-20261230-001','Historical invoice unchanged');
    ok(t.c.products[0].stock===18,'Exactly one stock deduction at checkout');
    const stored=t.c.localStorage.getItem('pos_sales_v1');ok(JSON.parse(stored)[0].number===sale.number,'Offline receipt persisted');
    // Read-only reports use sale timestamp, never the historical number prefix.
    vm.runInContext(report,t.c);t.c.sales.push({number:'INV-20261231-999',date:'2026-12-31T17:00:01Z',total:7,items:[]});
    t.c.renderReports();
    ok(t.get('#reportOrders').textContent==='2 ออเดอร์','Bangkok report includes wrong-prefix historical receipt without renumbering');
    ok(t.c.localStorage.getItem('pos_sales_v1')===stored,'Report does not rewrite storage');
    // Run the real durable receipt sync body against a recording in-memory API.
    const cloudPath=shop+'/pos-offline/cloud-sync-durable.js';
    if(fs.existsSync(path.join(root,cloudPath))){
     const cloud=read(cloudPath),sync=take(cloud,'async function syncReceipts()','  const productSet');
     const remote=[],beforeStock=t.c.products[0].stock;let offline=true;
     t.c.sales=JSON.parse(stored);
     Object.assign(t.c,{scope:'fixture_',SHOP_ID:shop,applying:false,idFor:id=>shop+':'+id,idFrom:id=>id.slice(shop.length+1),
      read:(k,f)=>JSON.parse(t.c.localStorage.getItem(k)||'null')??f,
      write:(k,v)=>t.c.localStorage.setItem(k,JSON.stringify(v)),render(){},
      cloud:{userId:()=>'fixture',hasSession:()=>true,query:async()=>[]},
      all:async()=>remote,
      upsert:async(table,rows)=>{if(table==='sales'){if(offline)throw Error('fixture offline');for(const row of rows){const i=remote.findIndex(x=>x.number===row.number);if(i<0)remote.push(row);else remote[i]=row;}}}
     });
     vm.runInContext(sync,t.c);
     await assert.rejects(()=>t.c.syncReceipts(),/fixture offline/);
     ok(t.c.localStorage.getItem('pos_sales_v1')===stored&&t.c.products[0].stock===beforeStock,'Failed sync preserves offline sale and stock');
     offline=false;await t.c.syncReceipts();await t.c.syncReceipts();
     ok(remote.length===2,'Repeated sync is idempotent by original number');
     ok(remote.find(x=>x.number.endsWith(sale.number)).sale_date===sale.date,'Sync keeps UTC timestamp');
     ok(t.c.products[0].stock===beforeStock,'Sync never deducts stock again');
     ok(remote.some(x=>x.number===shop+':INV-20261230-001'),'Sync preserves historical number and shop namespace');
    }
   }
   e.set('2026-12-31T16:59:59.999Z',1);vm.runInContext(confirm,e.c);e.c.confirmPayment();
   ok(e.c.sales[0].number.startsWith('INV-20261231-')&&e.c.sales[0].date==='2026-12-31T16:59:59.999Z','Single captured instant prevents midnight race');
  }
  e.set('2026-12-31T16:59:59Z');e.events.tick();let midnightRenders=0;e.c.renderReports=()=>midnightRenders++;
  e.set('2026-12-31T17:00:00Z');e.events.tick();e.events.tick();
  ok(midnightRenders===1,'Open report refreshes once at Bangkok midnight');
  for(const file of ['index.html','pos-offline/index.html','sw.js','pos-offline/sw.js']){
   ok(read(shop+'/'+file).includes('pos-time.js'),'Helper available in entry and offline cache '+file);
  }
 }
}
console.log('PASS '+checks+' assertions: two shops, three device timezones, midnight/year/leap-day, UTC timestamps, offline writes, actual sync, immutable history and stock.');
})().catch(e=>{console.error(e);process.exitCode=1});

