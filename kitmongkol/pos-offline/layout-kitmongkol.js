/* Workspace preferences are isolated from catalogue/profile data and other shops. */
(function () {
  const shell = document.querySelector('.app-shell'), toggle = document.getElementById('sidebarToggle');
  const sidebar = document.getElementById('shopSidebar');
  if (!shell || !toggle || !sidebar) return;
  const mobile = matchMedia('(max-width: 760px)');
  const preference = () => 'pos_barcode_shop_kitmongkol_sidebar_collapsed_v1' + (mobile.matches ? '_mobile' : '');
  function saved() { try { const value=localStorage.getItem(preference()); return value === null ? mobile.matches : value === '1'; } catch (_) { return mobile.matches; } }
  function setCollapsed(collapsed, persist = false) {
    shell.classList.toggle('sidebar-collapsed', collapsed);
    toggle.setAttribute('aria-expanded', String(!collapsed));
    toggle.setAttribute('aria-label', collapsed ? 'ขยายเมนู' : 'ยุบเมนู');
    toggle.title = collapsed ? 'ขยายเมนู' : 'ยุบเมนู';
    toggle.firstElementChild.textContent = collapsed ? '›' : '‹';
    if (persist) { try { localStorage.setItem(preference(), collapsed ? '1' : '0'); } catch (_) {} }
  }
  for (const nav of sidebar.querySelectorAll('.nav-item')) {
    const icon = nav.querySelector('span');
    if (icon) { icon.classList.add('nav-icon'); icon.setAttribute('aria-hidden','true'); }
    const label = document.createElement('span'); label.className = 'nav-label';
    for (const child of [...nav.childNodes]) if (child !== icon) label.appendChild(child);
    nav.appendChild(label);
    nav.setAttribute('aria-label', label.textContent.trim()); nav.title = label.textContent.trim();
  }
  toggle.addEventListener('click', () => setCollapsed(!shell.classList.contains('sidebar-collapsed'), true));
  sidebar.querySelector('.nav-list').addEventListener('click', event => {
    if (mobile.matches && event.target.closest('.nav-item')) setCollapsed(true, true);
  });
  mobile.addEventListener('change', () => setCollapsed(saved()));
  // Spend only spare grid space, keeping the same number of product columns.
  const main = shell.querySelector('.main-content');
  const grid = shell.querySelector('.product-grid');
  function fitCart() {
    let extra = 0;
    if (shell.classList.contains('sidebar-collapsed') && main.clientWidth >= 900) {
      const style = getComputedStyle(grid);
      const current = parseFloat(shell.style.getPropertyValue('--collapsed-cart-extra')) || 0;
      const inner = grid.clientWidth - parseFloat(style.paddingLeft) - parseFloat(style.paddingRight) + current;
      const gap = parseFloat(style.columnGap) || 12;
      const columns = Math.max(1, Math.floor((inner + gap) / (165 + gap)));
      extra = Math.min(32, Math.max(0, Math.floor(inner - columns * 165 - (columns - 1) * gap)));
    }
    const value = extra + 'px';
    if (shell.style.getPropertyValue('--collapsed-cart-extra') !== value) shell.style.setProperty('--collapsed-cart-extra', value);
  }
  new ResizeObserver(fitCart).observe(main);
  new ResizeObserver(fitCart).observe(grid);
  setCollapsed(saved());
})();
