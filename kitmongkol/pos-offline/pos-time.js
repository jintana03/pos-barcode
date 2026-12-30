/* Business dates are Bangkok/Gregorian; persisted instants remain UTC ISO strings. */
(function () {
  const zone = 'Asia/Bangkok';
  const formatter = new Intl.DateTimeFormat('en-GB-u-ca-gregory-nu-latn', {timeZone:zone,year:'numeric',month:'2-digit',day:'2-digit'});
  function dayKey(value = new Date()) {
    const date = new Date(value);
    if (!Number.isFinite(date.getTime())) return '';
    const parts = Object.fromEntries(formatter.formatToParts(date).map(p => [p.type,p.value]));
    return parts.year + parts.month + parts.day;
  }
  function invoiceNumber(instant, sales) {
    const day = dayKey(instant);
    if (!day) throw Error('วันที่ออกใบเสร็จไม่ถูกต้อง');
    return `INV-${day}-${String(sales.length + 1).padStart(3,'0')}`;
  }
  function refreshLabels(instant = new Date()) {
    for (const [id,options] of [['todayLabel',{weekday:'short',day:'numeric',month:'short',year:'numeric'}],['reportDate',{day:'numeric',month:'long',year:'numeric'}]]) {
      const node = document.getElementById(id);
      if (node) node.textContent = new Date(instant).toLocaleDateString('th-TH',{...options,timeZone:zone});
    }
  }
  window.posTime = {zone,dayKey,invoiceNumber,refreshLabels};
  let displayedDay = dayKey();
  function checkDay() {
    const current = dayKey();
    if (current === displayedDay) return;
    displayedDay = current;
    if (document.querySelector('.app-shell') && document.body.classList.contains('pos-authenticated')) {
      refreshLabels();
      if (typeof window.renderReports === 'function') window.renderReports();
    }
  }
  setInterval(checkDay, 30000);
  window.addEventListener('focus',checkDay);
  document.addEventListener('visibilitychange',checkDay);
})();
