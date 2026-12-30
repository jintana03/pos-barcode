/* Bill-only values never write to the product catalogue. */
(function () {
  const round = n => Math.round((Number(n) + Number.EPSILON) * 100) / 100;
  function line(item) {
    if (!item.billProduct) {
      const product = products.find(p => p.id === item.id);
      if (!product) throw Error('ไม่พบสินค้าในตะกร้า');
      item.billProduct = { ...product };
    }
    return { ...item.billProduct, name: item.billName ?? item.billProduct.name,
      price: item.billPrice ?? Number(item.billProduct.price || 0), qty: item.qty };
  }
  function items() { return cart.map(line); }
  function subtotal() { return round(items().reduce((sum, item) => sum + round(item.price * item.qty), 0)); }
  function totals(percent = Number(document.querySelector('#discountInput')?.value || 0)) {
    const sub = subtotal(), discount = round(sub * Math.min(100, Math.max(0, Number(percent) || 0)) / 100);
    return { subtotal: sub, discount, total: round(Math.max(0, sub - discount)) };
  }
  function valid() {
    return [...document.querySelectorAll('.bill-inline-input')].every(input => input.value.trim() !== '' && input.checkValidity());
  }
  function update() {
    const t = totals();
    for (const [id, value] of Object.entries({ subtotalText: t.subtotal, discountText: t.discount,
      totalText: t.total, paymentTotal: t.total, paymentDiscountAmount: t.discount })) {
      const el = document.getElementById(id); if (el) el.textContent = money(value);
    }
    const hint = document.getElementById('discountAmountHint');
    if (hint) hint.textContent = 'คิดเป็น ' + money(t.discount);
    document.getElementById('checkoutBtn').disabled = !cart.length || !valid();
    if (typeof updateChange === 'function') updateChange();
  }
  function isOverridden(item) {
    const value = line(item);
    return value.name !== item.billProduct.name || value.price !== Number(item.billProduct.price || 0);
  }
  function render() {
    const host = document.getElementById('cartItems');
    document.getElementById('cartCount').textContent = cart.reduce((sum, item) => sum + item.qty, 0);
    host.replaceChildren();
    if (!cart.length) host.innerHTML = '<div class="empty-state"><div class="empty-icon">🛒</div><strong>ยังไม่มีสินค้า</strong><span>เลือกสินค้าจากรายการด้านซ้าย</span></div>';
    for (const item of cart) {
      const value = line(item), row = document.createElement('div');
      row.className = 'cart-item bill-item';
      const details = document.createElement('div');
      const amount = document.createElement('strong');
      amount.className = 'bill-line-total';
      const priceColumn = document.createElement('div');
      priceColumn.className = 'bill-price-column';
      const note = document.createElement('small');
      note.className = 'bill-hint'; note.textContent = 'แก้ไขเฉพาะบิลนี้';
      function refresh() {
        amount.textContent = 'รวม ' + money(round(line(item).price * item.qty));
        amount.hidden = item.qty === 1;
        note.hidden = !isOverridden(item);
        row.classList.toggle('bill-overridden', !note.hidden);
      }
      function editor(field, numeric) {
        const button = document.createElement('button');
        button.type = 'button';
        button.className = 'bill-edit-trigger bill-' + field + '-display';
        const label = numeric ? 'ราคาต่อหน่วย' : 'ชื่อสินค้า';
        button.title = 'คลิกเพื่อแก้' + label + 'เฉพาะบิล';
        function display() {
          const current = line(item);
          button.textContent = numeric ? money(current.price) : current.name;
          button.setAttribute('aria-label', 'แก้' + label + 'เฉพาะบิล ' + button.textContent);
        }
        button.onclick = () => {
          const input = document.createElement('input');
          input.className = 'bill-inline-input bill-' + field;
          input.type = numeric ? 'number' : 'text'; input.required = true;
          input.value = numeric ? line(item).price : line(item).name;
          input.setAttribute('aria-label', label + 'เฉพาะบิล ' + line(item).name);
          if (numeric) { input.min = '0'; input.step = 'any'; input.inputMode = 'decimal'; }
          function apply() {
            const usable = numeric ? input.value !== '' && Number.isFinite(Number(input.value)) && Number(input.value) >= 0 : Boolean(input.value.trim());
            input.setCustomValidity(usable ? '' : numeric ? 'กรุณากรอกราคาตั้งแต่ 0 ขึ้นไป' : 'กรุณากรอกชื่อสินค้า');
            if (usable) {
              const next = numeric ? round(input.value) : input.value;
              const key = numeric ? 'billPrice' : 'billName';
              const original = numeric ? Number(item.billProduct.price || 0) : item.billProduct.name;
              if (next === original) delete item[key]; else item[key] = next;
              refresh();
            }
            update(); return usable;
          }
          input.addEventListener('input', apply);
          input.addEventListener('keydown', event => {
            if (event.key === 'Enter' && !event.isComposing) {
              event.preventDefault();
              if (apply()) { input.blur(); button.focus({preventScroll:true}); }
              else input.reportValidity();
            }
          });
          input.addEventListener('blur', () => {
            // Invalid drafts never replace the last valid bill value.
            apply(); display(); input.replaceWith(button); refresh(); update();
          }, {once:true});
          button.replaceWith(input); input.focus({preventScroll:true}); input.select();
        };
        display(); return button;
      }
      const name = editor('name', false);
      const priceLine = document.createElement('div'); priceLine.className = 'bill-unit-price';
      priceLine.append(editor('price', true));
      const unit = document.createElement('small');
      unit.className = 'bill-price-unit';
      unit.textContent = 'ต่อ ' + (value.unit || 'ชิ้น');
      priceColumn.append(priceLine, unit, amount);
      const qty = document.createElement('div'); qty.className = 'qty-control';
      for (const [label, delta] of [['−', -1], ['＋', 1]]) {
        const b = document.createElement('button'); b.type = 'button'; b.textContent = label;
        b.setAttribute('aria-label', (delta < 0 ? 'ลดจำนวน ' : 'เพิ่มจำนวน ') + value.name);
        b.onclick = () => changeQty(item.id, delta); qty.appendChild(b);
        if (delta < 0) { const count = document.createElement('span'); count.textContent = item.qty; qty.appendChild(count); }
      }
      refresh(); details.append(name, qty, note); row.append(details, priceColumn); host.appendChild(row);
    }
    update();
  }
  window.posBill = { line, items, subtotal, totals, update, render, round, valid, isOverridden };
})();

