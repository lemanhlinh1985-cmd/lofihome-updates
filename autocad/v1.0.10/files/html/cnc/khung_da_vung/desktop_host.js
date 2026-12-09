(function (root) {
  'use strict';

  const host = root.CorelHost;
  if (!host) return;
  const kind = 'special_frame_config';
  const editor = 'kdv_three_zone';
  const configTypes = new Set([kind, 'panel_config', 'source_config', 'config']);
  const spec = root.LofiKdvAssets;
  const isJdp = spec.host === 'jdp';
  const settingsType = 'LOFIHOME_MULTI_ZONE_FRAME';
  const limit = 256 * 1024;
  let pendingSelection = null;

  if (!isJdp) {
    const forward = root.lofiCNCReply;
    root.lofiCNCReply = function (reply) {
      if (pendingSelection && configTypes.has(reply?.type)) {
        pendingSelection.reply = reply;
        return;
      }
      return forward.apply(this, arguments);
    };
  }

  function checkFrames(frames) {
    if (!Array.isArray(frames) || frames.length < 1 || frames.length > 4) {
      throw Error('Cấu hình phải có từ 1 đến 4 khung.');
    }
    const data = JSON.stringify(frames);
    if (new Blob([data]).size > limit) throw Error('Tệp thông số khung quá lớn.');
    return JSON.parse(data);
  }

  function identity(reply) {
    const id = reply?.config?.special_frame_id;
    if (reply?.type !== kind || reply.config?.editor !== editor || !id || typeof id !== 'string') {
      throw Error('Hãy chọn một cụm Khung đa vùng của LOFIHOME.');
    }
    if (spec.host === 'autocad') {
      const { handle, document } = reply.selection || {};
      if (typeof handle !== 'string' || !/^[a-f0-9]+$/i.test(handle) ||
          typeof document !== 'string' || !document) throw Error('Hãy chọn lại cụm khung trong AutoCAD.');
      return { id, handle, document };
    }
    if (spec.host === 'rhino') {
      const object = reply.object_id;
      if (typeof object !== 'string' || !/^[a-f0-9-]{36}$/i.test(object)) {
        throw Error('Hãy chọn lại cụm khung trong Rhino.');
      }
      return { id, object };
    }
    return { id };
  }

  async function readSelected() {
    if (pendingSelection) throw Error('Đang đọc cụm khung đã chọn.');
    const state = {};
    pendingSelection = state;
    try {
      await host.send('panel_load_selected', {});
      const target = identity(state.reply);
      return { target, frames: checkFrames(state.reply.config.frames) };
    } finally {
      pendingSelection = null;
    }
  }

  async function readFile() {
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = '.json,application/json';
    input.hidden = true;
    document.body.append(input);
    try {
      const file = await new Promise(resolve => {
        input.addEventListener('cancel', () => resolve(null), { once:true });
        input.addEventListener('change', () => resolve(input.files[0]), { once:true });
        input.click();
      });
      if (!file) return null;
      if (file.size > limit) throw Error('Tệp thông số khung quá lớn.');
      let record;
      try { record = JSON.parse(await file.text()); }
      catch (error) { throw Error('Tệp thông số khung JSON không đọc được.'); }
      if (record?.type !== settingsType || record.version !== 1) {
        throw Error('Hãy chọn tệp thông số Khung đa vùng đã lưu từ LOFIHOME.');
      }
      return { target:null, frames:checkFrames(record.frames) };
    } finally {
      input.remove();
    }
  }

  function createId() {
    if (root.crypto?.randomUUID) return root.crypto.randomUUID();
    return Date.now().toString(36) + '-' + Math.random().toString(36).slice(2);
  }

  async function apply(frames, target, live) {
    const built = root.LofiKdvGeometry.build(frames);
    if (!live()) return target;
    if (isJdp) {
      await root.LofiJdpAdapter.sendDxf(root.LofiCNCPanel.dxf(built), built.name);
      return null;
    }

    built.config.special_frame_id = target ? target.id : createId();
    const packet = host.packet(built, kind);
    if (target) {
      const current = (await readSelected()).target;
      if (!live()) return target;
      if (JSON.stringify(current) !== JSON.stringify(target)) {
        throw Error('Cụm khung đang chọn đã đổi. Bấm Lấy khung chọn trước khi cập nhật.');
      }
      if (target.handle) packet.expected_frame_selection = { handle:target.handle, document:target.document };
      if (target.object) packet.selected_object = target.object;
    }
    await host.send(target ? 'corel_update' : 'corel_create', packet);
    if (!live()) return null;

    const selected = await readSelected().catch(() => null);
    if (!live()) return null;
    return selected?.target.id === built.config.special_frame_id ? selected.target : null;
  }

  async function save(frames) {
    const record = { type:settingsType, version:1, frames:checkFrames(frames) };
    await host.send('export', {
      format:'json', name:'LOFIHOME_Khung_da_vung', content:JSON.stringify(record, null, 2)
    });
  }

  root.LofiKdvDesktopHost = {
    read: isJdp ? readFile : readSelected, apply, save, isJdp, name:spec.name
  };
})(window);
