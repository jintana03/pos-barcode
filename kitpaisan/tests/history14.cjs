const assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm'),path=require('node:path');
const root=path.resolve(__dirname,'..');
let count=0;
for(const tz of ['UTC','Asia/Bangkok','America/Los_Angeles']){
 process.env.TZ=tz;
 const c={Intl,Date,setInterval(){},addEventListener(){},document:{addEventListener(){},getElementById(){}}};c.window=c;vm.createContext(c);
 vm.runInContext(fs.readFileSync(path.join(root,'pos-offline/pos-time.js'),'utf8'),c);
 vm.runInContext(fs.readFileSync(path.join(root,'pos-offline/history-kitpaisan.js'),'utf8'),c);
 const now='2026-12-31T17:01:00Z';
 assert.equal(c.posHistory.range(now).start,'20261219');count++;
 assert.equal(c.posHistory.range(now).end,'20270101');count++;
 const data=[
  {number:'old-number-do-not-rewrite',date:'2026-12-18T17:00:00Z'},
  {number:'outside',date:'2026-12-18T16:59:59.999Z'},
  {number:'latest',date:now},
  {number:'future',date:'2027-01-01T17:00:00Z'},
  {number:'bad',date:'invalid'}
 ];
 const original=JSON.stringify(data);
 assert.equal(c.posHistory.recent(data,now).map(s=>s.number).join(','),'latest,old-number-do-not-rewrite');count++;
 assert.equal(JSON.stringify(data),original);count++;
 assert.equal(c.posHistory.recent(Array.from({length:100},(_,i)=>({number:String(i),date:now})),now).length,100);count++;
 assert.equal(c.posHistory.range('2028-02-29T17:01:00Z').start,'20280217');count++;
}
console.log('PASS '+count+' assertions: 14 Bangkok calendar days, year/leap boundaries, >20 rows, immutable data, 3 timezones');

