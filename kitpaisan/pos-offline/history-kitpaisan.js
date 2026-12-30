/* Read-only view over the existing shop-scoped sales; never deletes history. */
(function () {
  function range(now = new Date()) {
    const end = window.posTime.dayKey(now);
    const day = new Date(end.slice(0,4)+'-'+end.slice(4,6)+'-'+end.slice(6,8)+'T00:00:00Z');
    day.setUTCDate(day.getUTCDate()-13);
    const start=day.toISOString().slice(0,10).replaceAll('-','');
    return {start,end};
  }
  function recent(sales, now = new Date()) {
    const {start,end}=range(now);
    return sales.filter(sale=>{
      const key=window.posTime.dayKey(sale.date);
      return key && key>=start && key<=end;
    }).sort((a,b)=>new Date(b.date)-new Date(a.date));
  }
  function label(now = new Date()) {
    const {start,end}=range(now);
    const format=key=>new Date(key.slice(0,4)+'-'+key.slice(4,6)+'-'+key.slice(6,8)+'T00:00:00+07:00').toLocaleDateString('th-TH',{timeZone:'Asia/Bangkok',day:'numeric',month:'short',year:'numeric'});
    return format(start)+' – '+format(end)+' (รวมวันนี้)';
  }
  window.posHistory={range,recent,label};
})();

