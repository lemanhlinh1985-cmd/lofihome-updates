(function () {
  'use strict';
  const cards = document.getElementById('originalCards');
  const group = document.getElementById('originalGroup');
  const search = document.getElementById('originalSearch');
  const library = document.getElementById('originalLibrary');
  const layout = library && library.querySelector('.original-layout');
  if (!cards || !group || !search || !layout || window.KDVLibrary) return;
  const olderCard = !!cards.dataset.kdvAttached;
  const selector = '[data-id="khung_da_vung"]';
  const tile = document.createElement('button');
  tile.type = 'button';
  tile.className = 'original-card';
  tile.dataset.id = 'khung_da_vung';
  tile.setAttribute('aria-label', 'Khung đa vùng, chọn từng khung và ba vùng');
  const img = document.createElement('img');
  img.alt = '';
  const thumb = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 128 112"><rect width="128" height="112" fill="#f6f4ec"/><g fill="none" stroke="#386858" stroke-width="2.8"><path d="M8 8h112v96H8zM36 8v96M64 8v96M92 8v96M8 40h112M8 72h112"/></g></svg>';
  img.src = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(thumb);
  const label = document.createElement('span');
  label.textContent = 'Khung đa vùng';
  const category = document.createElement('small');
  category.textContent = 'Hình học đặc biệt';
  tile.append(img, label, category);
  const fold = s => s.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/đ/g, 'd');
  const style = document.createElement('style');
  style.textContent = `
    .original-browser.kdv-picking > :not(#kdvGalleryPanel) {display:none!important}
    #kdvGalleryPanel {flex:1;min-height:0;height:100%;min-width:0}
    #originalLibrary.kdv-active .original-heading {
      flex-wrap:nowrap; justify-content:flex-start; overflow-x:auto; align-items:center;
    }
    #originalLibrary.kdv-active .original-heading > #lofiPreviewToolbar,
    #originalLibrary.kdv-active .original-heading > .panel-mode {
      flex:none; flex-wrap:nowrap; white-space:nowrap;
    }
    #originalLibrary.kdv-active #lofiPreviewToolbar :is(.preview-tools,.panel-zoom) {flex-wrap:nowrap}
    #kdvFrameTools {
      display:flex; flex:none; align-items:center; gap:4px; margin-right:auto;
      padding-left:8px; border-left:1px solid #cbd5e1;
    }
    #kdvFrameTabs {display:flex; gap:inherit; padding:0; border:0; margin:0}
    #kdvFrameTabs button {font-size:11px; min-height:27px; padding:4px 8px; white-space:nowrap}
    #kdvFrameTabs button.on {color:#fff; background:#087f63; border-color:#087f63}
    #kdvFrameTabs button:focus-visible {outline:2px solid #174b6b; outline-offset:-3px}
    @media(max-width:1330px) {
      #originalLibrary.kdv-active .original-heading,
      #originalLibrary.kdv-active .original-heading > #lofiPreviewToolbar {gap:4px}
      #originalLibrary.kdv-active .original-heading button {font-size:11px; padding-inline:5px}
      #kdvFrameTools {padding-left:5px; gap:3px}
    }
    @media(min-width:1075px) and (max-width:1210px) {
      #originalLibrary.kdv-active .original-heading button {padding-inline:3px}
      #originalLibrary.kdv-active .original-heading :is(.preview-tools,.panel-zoom,.panel-mode,#lofiHeadingActions) {gap:2px}
      #originalLibrary.kdv-active #panelZoomValue {min-width:34px}
    }
    @media(min-width:1075px) and (max-width:1110px) {
      #originalLibrary.kdv-active .original-heading button {padding:4px 2px}
      #originalLibrary.kdv-active .original-heading #lofiPreviewToolbar button,
      #originalLibrary.kdv-active .original-heading .panel-mode button,
      #originalLibrary.kdv-active .original-heading #lofiHeadingActions button {padding:4px 2px; font-size:11px}
      #originalLibrary.kdv-active .original-heading #lofiPreviewToolbar :is(.panel-zoom,.preview-tools) {gap:2px}
      #originalLibrary.kdv-active .original-heading #kdvFrameTools {gap:2px; padding-left:3px}
    }
    @media(max-width:1074px) {
      #originalLibrary.kdv-active .original-heading {display:grid; grid-template-columns:max-content max-content}
      #originalLibrary.kdv-active .original-heading > .panel-mode {grid-row:2; justify-self:start}
      #originalLibrary.kdv-active #lofiHeadingActions {grid-row:2; justify-self:end}
    }
    @media(max-width:880px) {
      #originalLibrary.kdv-active .original-heading button {padding-inline:3px}
    }
    #kdvPreview,#kdvSettings {display:none}
    #originalLibrary.kdv-active .original-layout > :not(.original-browser):not(#kdvPreview):not(#kdvSettings),
    #originalLibrary.kdv-active #specialFramePickBanner {display:none!important}
    #originalLibrary.kdv-active #kdvPreview,#originalLibrary.kdv-active #kdvSettings {
      display:flex!important; flex-direction:column; min-height:0; min-width:0; border-radius:8px;
      background:white; padding:10px; box-sizing:border-box; overflow:hidden;
    }
    #originalLibrary.kdv-active #kdvSettings {overflow:auto}
    #originalLibrary.kdv-active .original-layout {grid-template-rows:minmax(0,1fr)}
    #originalLibrary.kdv-active .original-browser {grid-row:1;grid-column:1}
    #originalLibrary.kdv-active #kdvPreview {grid-column:2;grid-row:1}
    #originalLibrary.kdv-active #kdvSettings {grid-column:3;grid-row:1}
    @media(max-width:850px){
      #originalLibrary.kdv-active .original-layout {grid-template-columns:minmax(0,1fr);grid-template-rows:auto auto auto}
      #originalLibrary.kdv-active #kdvPreview {grid-column:1;grid-row:1;min-height:310px;height:49vh}
      #originalLibrary.kdv-active #kdvSettings {grid-column:1;grid-row:2;max-height:55vh}
      #originalLibrary.kdv-active .original-browser {grid-column:1;grid-row:3}
    }
  `;
  document.head.append(style);
  const pane = (id, title) => {
    const box = document.createElement('section');
    box.id = id; box.setAttribute('aria-label', title); layout.append(box);
    return box.attachShadow({mode:'open'});
  };
  const preview = pane('kdvPreview', 'Xem trước khung đa vùng');
  const settings = pane('kdvSettings', 'Chỉnh từng khung');
  const heading = library.querySelector('.original-heading');
  const host = window.LofiKdvDesktopHost;
  const assets = window.LofiKdvAssets;
  let token = '', controller = null, target = null, pending = false;

  function initial() {
    return Array.from({length:4}, () => structuredClone(assets.template));
  }

  async function apply(frames) {
    const session = token;
    const updating = !!target;
    pending = true;
    try {
      target = await host.apply(frames, target, () => session === token);
      if (session !== token) return;
      const message = host.isJdp ? 'Đã gửi đường bao sang JDPaint.'
        : (updating ? 'Đã cập nhật khung trong ' : 'Đã tạo khung trong ') + host.name + '.';
      controller.saved(!!target, message);
      if (host.isJdp) preview.getElementById('apply').textContent = 'Gửi sang JDPaint';
    } catch (error) {
      if (session === token) controller.error(error.message);
    } finally {
      if (session === token) pending = false;
    }
  }

  function addActions(footer) {
    const button = (label, action) => {
      const element = document.createElement('button');
      element.type = 'button';
      element.className = 'kdv-secondary';
      element.textContent = label;
      element.onclick = async () => {
        if (pending) return;
        const session = token;
        pending = true;
        try { await action(() => token === session); }
        catch (error) { if (token === session) controller.error(error.message); }
        finally { if (token === session) pending = false; }
      };
      footer.insertBefore(element, footer.querySelector('#apply'));
    };
    button('Khung mới', () => mount(initial()));
    button(host.isJdp ? 'Mở thông số' : 'Lấy khung chọn', async live => {
      const loaded = await host.read();
      if (loaded && live()) mount(loaded.frames, loaded.target);
    });
    if (host.isJdp) button('Lưu thông số', () => host.save(controller.settings()));
  }
  function mount(frames, selectedTarget = null) {
    controller?.dispose();
    target = selectedTarget;
    const doc = new DOMParser().parseFromString(assets.html, 'text/html');
    const css = document.createElement('style');
    css.textContent = assets.css + `
      :host {font:13px/1.4 "Segoe UI",Arial,sans-serif;color:#294554}
      .view {position:static;align-self:stretch;display:flex;flex:1;min-height:0;height:auto;max-height:none}
      #drawing {flex:1 1 0;width:100%;min-height:80px;background-color:#eeebe5;
        background-image:linear-gradient(#d6d2c641 1px,transparent 1px),linear-gradient(90deg,#d6d2c641 1px,transparent 1px);
        background-size:22px 22px}
      .caption {padding-bottom:0}
      footer {padding:6px 0 0;min-height:32px;flex-shrink:0;flex-wrap:wrap}
      footer #message {min-width:110px}
      footer .kdv-secondary {background:#f6f9fa;color:#294554;border:1px solid #cbd5e1;padding:5px 7px;font-size:11px}
      .four {grid-template-columns:repeat(2,minmax(0,1fr))}
      @media(min-width:1300px){.four {grid-template-columns:repeat(4,minmax(0,1fr))}}
    `;
    const tabs = doc.getElementById('tabs');
    if (heading) {
      const tools = document.createElement('div');
      tools.id = 'kdvFrameTools';
      tabs.id = 'kdvFrameTabs';
      tools.append(tabs);
      heading.querySelector('#kdvFrameTools')?.remove();
      heading.insertBefore(tools, heading.querySelector('.panel-mode'));
    } else {
      doc.querySelector('.view').prepend(doc.querySelector('header'));
    }
    const footer = doc.querySelector('footer');
    addActions(footer);
    preview.replaceChildren(css, doc.querySelector('.view'), footer);
    settings.replaceChildren(css.cloneNode(true), doc.querySelector('.controls'));
    const by = id => {
      if (id === 'tabs') return tabs;
      return preview.getElementById(id) || settings.getElementById(id);
    };
    controller = window.createKdvEditor(by, apply);
    controller.init({frames, template:structuredClone(assets.template), editing:!!target, art:{}});
    if (host.isJdp) by('apply').textContent = 'Gửi sang JDPaint';
  }
  function markCard() {
    const card = cards.querySelector(selector);
    if (card) {
      card.classList.toggle('selected', !!token);
      card.setAttribute('aria-pressed', String(!!token));
    }
  }
  function close() {
    if (!token) return;
    controller?.dispose();
    token = ''; controller = null; target = null; pending = false;
    library.classList.remove('kdv-active');
    heading?.querySelector('#kdvFrameTools')?.remove();
    preview.replaceChildren(); settings.replaceChildren(); markCard();
  }
  function open() {
    if (token) return;
    // The category can automatically enter the host's two-zone editor.
    if (library.classList.contains('special-frame-active')) {
      const back = document.querySelector('#specialFramePickBanner button');
      if (back) back.click();
    }
    token = Date.now().toString(36) + '-' + Math.random().toString(36).slice(2);
    library.classList.add('kdv-active'); markCard();
    mount(initial());
  }
  window.KDVLibrary = { open, close };
  function sync() {
    const special = group.value === 'lofi_special_geometry';
    const match = (special || group.value === 'all') &&
      fold('Khung đa vùng Khung 1 2 3 4 Ba vùng Hình học đặc biệt').includes(fold(search.value.trim()));
    if (!match) {
      if (cards.contains(tile)) tile.remove();
      return;
    }
    if (!cards.contains(tile)) {
      const empty = cards.querySelector('.original-empty');
      if (empty) empty.remove();
      cards.appendChild(tile);
    }
    document.getElementById('originalCount').textContent = cards.querySelectorAll('.original-card').length + ' mẫu';
  }
  library.addEventListener('click', event => {
    if (event.target.closest(selector)) {
      event.preventDefault(); event.stopPropagation(); open();
    } else if (event.target.closest('.original-card,#originalFilters button,#moduleMode,#panelMode')) {
      close();
    }
  }, true);
  document.getElementById('designerTab')?.addEventListener('click', close, true);
  group.addEventListener('change', () => { if (group.value !== 'lofi_special_geometry') close(); });
  if (!olderCard) {
    new MutationObserver(() => {sync();markCard();}).observe(cards, {childList:true});
    group.addEventListener('change', () => setTimeout(sync, 0));
    search.addEventListener('input', () => setTimeout(sync, 0));
    sync();
  }
})();
