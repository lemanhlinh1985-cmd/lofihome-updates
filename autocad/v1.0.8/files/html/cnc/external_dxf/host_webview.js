(function (root) {
  'use strict';
  if (root.LofiExternalDXFHost) return;
  const ID = /^patterns__dxf_[0-9a-f]{32}$/, DB = 'LOFIHOME.ExternalDXF.v1';
  const encoder = new TextEncoder(), MAX_BYTES = 8000000;
  let database, uiReady, inbound = Promise.resolve(), configGeneration = 0;
  const ready = new Promise(resolve => { uiReady = resolve; });
  function markReady() {
    if (root.LofiDXFUI && typeof root.LofiDXFUI.register === 'function') uiReady();
  }
  root.addEventListener('lofi-external-dxf-ready', markReady);
  root.addEventListener('lofi-panel-preview-cleared', () => { configGeneration++; });
  function fail(message) { throw Error(message); }
  function bounded(value, limit) {
    const text = JSON.stringify(value);
    if (encoder.encode(text).length > (limit || 32000000)) fail('Dữ liệu DXF/cấu hình quá lớn.');
    return JSON.parse(text);
  }
  function validId(id) { if (typeof id !== 'string' || !ID.test(id)) fail('Mã DXF không hợp lệ.'); return id; }
  function normalized(input) {
    if (!input || typeof input !== 'object' || Array.isArray(input)) fail('Thiếu hình DXF.');
    const w = input.width, h = input.height;
    if (![w, h].every(v => typeof v === 'number' && Number.isFinite(v) && v > 0 && v <= 10000))
      fail('Kích thước DXF phải lớn hơn 0 và tối đa 10.000 mm.');
    if (!Array.isArray(input.parts) || input.parts.length < 1 || input.parts.length > 1024)
      fail('Số vùng vật liệu DXF không hợp lệ.');
    let vertices = 0;
    function ring(points) {
      if (!Array.isArray(points) || points.length < 3) fail('Đường bao DXF không hợp lệ.');
      vertices += points.length;
      if (vertices > 35000) fail('Mẫu DXF vượt 35.000 đỉnh.');
      return points.map(p => {
        if (!Array.isArray(p) || p.length !== 2 || !p.every((n, k) => typeof n === 'number' &&
            Number.isFinite(n) && n >= 0 && n <= [w, h][k] + 0.0002)) fail('Tọa độ DXF không hợp lệ.');
        return [p[0], p[1]];
      });
    }
    const parts = input.parts.map(p => {
      if (!p || typeof p !== 'object' || !Array.isArray(p.holes)) fail('Sai cấu trúc vùng DXF.');
      return {outer: ring(p.outer), holes: p.holes.map(ring)};
    });
    return {shape: {width: w, height: h, thickness: 17.5, full_panel: true, parts}, vertices};
  }
  async function record(name, input, expected) {
    const parsed = normalized(input), shape = parsed.shape;
    name = Array.from(String(name == null ? '' : name).trim()).slice(0, 90).join('') || 'Mẫu DXF';
    if (!root.crypto || !root.crypto.subtle) fail('WebView chưa hỗ trợ xác minh mã DXF.');
    const digest = await root.crypto.subtle.digest('SHA-256', encoder.encode(JSON.stringify([name, shape])));
    const id = 'patterns__dxf_' + Array.from(new Uint8Array(digest), b => b.toString(16).padStart(2, '0')).join('').slice(0, 32);
    if (expected != null && validId(expected) !== id) fail('Hình DXF nhúng không khớp mã mẫu.');
    if (input.id != null && input.id !== id) fail('Mã của hình DXF không khớp dữ liệu.');
    const d = shape.parts.flatMap(p => [p.outer].concat(p.holes)).map(r =>
      'M' + r.map(p => p.map(v => Math.round(v * 100) / 100).join(',')).join('L') + 'Z').join('');
    const svg = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ' + shape.width + ' ' + shape.height +
      '"><path transform="translate(0 ' + shape.height + ') scale(1 -1)" fill="#a66c3e" fill-rule="evenodd" d="' + d + '"/></svg>';
    shape.id = id;
    const item = {id, name, group: 'patterns', category: 'Mẫu DXF ngoài', width: shape.width, height: shape.height,
      thickness: 17.5, model_status: 'closed', model: 'module.skp', source: 'prepared/' + id + '.json',
      parts: shape.parts.length, vertices: parsed.vertices, origin: 'DXF · ' + name,
      preview_url: 'data:image/svg+xml;base64,' + root.btoa(svg)};
    bounded({name, shape}, MAX_BYTES);
    return {id, item, shape};
  }
  function open() {
    if (!database) database = new Promise((resolve, reject) => {
      if (!root.indexedDB) return reject(Error('WebView không có bộ nhớ mẫu DXF.'));
      const request = root.indexedDB.open(DB, 1);
      request.onupgradeneeded = () => request.result.createObjectStore('items', {keyPath: 'id'});
      request.onsuccess = () => {
        request.result.onversionchange = () => { request.result.close(); database = null; };
        resolve(request.result);
      };
      request.onerror = () => { database = null; reject(Error('Không mở được thư viện DXF: ' + request.error.message)); };
      request.onblocked = () => reject(Error('Một cửa sổ LofiHome khác đang nâng cấp thư viện DXF.'));
    });
    return database;
  }
  async function transaction(mode, work) {
    const db = await open();
    return new Promise((resolve, reject) => {
      const tx = db.transaction('items', mode), store = tx.objectStore('items');
      let result;
      tx.oncomplete = () => resolve(result);
      tx.onabort = tx.onerror = () => reject(Error('Không lưu/đọc được mẫu DXF: ' + (tx.error ? tx.error.message : 'Giao dịch bị hủy.')));
      try { work(store, value => { result = value; }); }
      catch (error) { tx.abort(); reject(error); }
    });
  }
  async function get(id) {
    validId(id);
    const found = await transaction('readonly', (s, set) => { const r = s.get(id); r.onsuccess = () => set(r.result); });
    if (!found) fail('Không tìm thấy mẫu DXF ' + id + '. Hãy nhập lại file hoặc mở cấu hình có nhúng mẫu.');
    return record(found.item.name, found.shape, id);
  }
  async function put(records) {
    await transaction('readwrite', s => records.forEach(r => s.put(r)));
  }
  async function register(records) {
    markReady(); await ready;
    records.forEach(r => root.LofiDXFUI.register(r.item, r.shape));
  }
  async function load(id) { const r = await get(id); await register([r]); return r.shape; }
  function nodes(value) {
    const found = [];
    function visit(o, depth) {
      if (depth > 60) fail('Cấu hình DXF lồng quá nhiều lớp.');
      if (!o || typeof o !== 'object') return;
      if (typeof o.dxf_pattern_id === 'string' && o.dxf_pattern_id.startsWith('patterns__dxf_'))
        fail('Hoa văn thay thế phải là mẫu Hình học trong thư viện, chưa hỗ trợ dùng một mẫu DXF ngoài khác.');
      if (typeof o.id === 'string' && o.id.startsWith('patterns__dxf_')) { validId(o.id); found.push(o); }
      Object.keys(o).forEach(k => { if (!['external_dxf', 'parts', 'preview_url'].includes(k)) visit(o[k], depth + 1); });
    }
    visit(value, 0); return found;
  }
  async function prepare(value) {
    const copy = bounded(value), pending = new Map();
    const entries = nodes(copy);
    // Validate every embedded asset before committing any of them or forwarding a native operation.
    for (const node of entries) {
      const id = node.id;
      let r;
      const packet = node.external_dxf;
      if (packet) {
        if (typeof packet !== 'object' || typeof packet.name !== 'string') fail('Mẫu DXF nhúng không hợp lệ.');
        r = await record(packet.name, packet.shape, id);
      } else r = pending.get(id) || await get(id);
      if (pending.has(id) && JSON.stringify(pending.get(id).shape) !== JSON.stringify(r.shape))
        fail('Các hình DXF cùng mã không khớp nhau.');
      pending.set(id, r);
      node.external_dxf = {name: r.item.name, shape: r.shape};
    }
    if (pending.size) {
      bounded(copy);
      await put(Array.from(pending.values()));
      await register(Array.from(pending.values()));
    }
    return copy;
  }
  async function deliver(packet) { markReady(); await ready; root.LofiDXFUI.receive(packet); }
  async function call(action, payload) {
    let args, id;
    try {
      args = typeof payload === 'string' ? bounded(JSON.parse(payload), MAX_BYTES) : bounded(payload || {}, MAX_BYTES); id = args.id;
      if (action === 'save') {
        const r = await record(args.name, args.shape); await put([r]);
        await deliver({item: r.item, shape: r.shape, selected: true}); return r.item;
      }
      if (action === 'load') {
        const r = await get(id); await deliver({item: r.item, shape: r.shape}); return r.shape;
      }
      if (action === 'list') {
        const stored = await transaction('readonly', (s, set) => { const r = s.getAll(); r.onsuccess = () => set(r.result); });
        const list = [];
        for (const r of stored.sort((a, b) => a.id.localeCompare(b.id))) list.push((await record(r.item.name, r.shape, r.id)).item);
        for (let i = 0; i < list.length; i += 12) await deliver({items: list.slice(i, i + 12)});
        return list;
      }
      fail('Lệnh thư viện DXF không được hỗ trợ.');
    } catch (e) { await deliver({error: e.message, id}); return null; }
  }
  function report(error, message) {
    if (!root.lofiCNCReply) return;
    if (message && ['panel_create', 'panel_update'].includes(message.action))
      root.lofiCNCReply({type: 'panel_operation_done', action: message.action,
        request_id: message.payload && message.payload.request_id, ok: false, message: error.message});
    else root.lofiCNCReply({type: 'error', message: error.message});
  }
  const previousReply = root.lofiCNCReply;
  if (typeof previousReply === 'function') root.lofiCNCReply = function (packet) {
    const generation = packet && packet.config ? ++configGeneration : configGeneration;
    try {
      if (!packet || !packet.config || !nodes(packet.config).length) return previousReply.apply(this, arguments);
    } catch (error) { return previousReply.call(this, {type: 'error', message: error.message}); }
    const receiver = this;
    inbound = inbound.then(async () => {
      const restored = Object.assign({}, packet, {config: await prepare(packet.config)});
      if (generation === configGeneration) return previousReply.call(receiver, restored);
    }).catch(e => { if (generation === configGeneration) previousReply.call(receiver, {type: 'error', message: e.message}); });
    return inbound;
  };
  if (root.sketchup && typeof root.sketchup.cnc_action === 'function') {
    const previous = root.sketchup.cnc_action;
    root.sketchup.cnc_action = function (json) {
      let message;
      try {
        message = JSON.parse(json);
        if (!nodes(message.payload).length) return previous.apply(this, arguments);
      } catch (error) { report(error, message); return; }
      const receiver = this;
      return prepare(message.payload).then(payload => previous.call(receiver, JSON.stringify(Object.assign({}, message, {payload}))))
        .catch(error => report(error, message));
    };
  }
  root.LofiExternalDXFHost = {call, load, prepare, storage: DB, version: '1.9.2'};
  markReady();
})(window);
