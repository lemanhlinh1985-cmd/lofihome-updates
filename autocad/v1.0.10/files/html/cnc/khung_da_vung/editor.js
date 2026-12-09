window.createKdvEditor = function (by, apply) {
  'use strict';
  const sides = {left:'Trái',right:'Phải',top:'Trên',bottom:'Dưới'};
  const names = {1:['Toàn bộ'], 2:['Trên', 'Dưới'], 3:['Trên', 'Giữa', 'Dưới']};
  const separate = ['top', 'middle', 'bottom'];
  const fields = {}, zoneFields = {};
  const railOptions = {upperRail:'omitUpper', lowerRail:'omitLower'};
  const svgNS = 'http://www.w3.org/2000/svg';
  let frames = [], template, stock, artwork, n = 1, active = 0, busy = false, editing = false, joinNotice = '';
  const frame = () => frames[active];
  const countInput = by('count'), totalInput = by('total-width');
  let pool = [], pendingTotal = false;
  const totalWidth = () => frames.every(f=>Number.isFinite(f.width))
    ? frames.reduce((sum,f)=>sum+f.width,0) : null;
  const displayWidth = w => w == null ? '' : String(+w.toFixed(3));
  function distribute(total) {
    // Keep full precision for the model, even for thirds of a millimetre.
    for (const f of frames) f.width = total / frames.length;
    fields.width.value = displayWidth(frame().width);
  }
  const joinArt = by('join-art'), joinFrames = by('join-frames');
  const selected = () => frame().zones.filter(z => z.checked);
  const clone = x => JSON.parse(JSON.stringify(x));
  const mm = x => x.toLocaleString('vi-VN', {maximumFractionDigits:2});
  const valid = (x,min) => Number.isFinite(x) && x >= min && x <= 100000;
  const validInsets = z => Object.keys(sides).every(key => valid(z[key],0));

  function zoneKeys(f) {
    if (f.omitUpper && f.omitLower) return ['whole'];
    if (f.omitUpper) return ['upper', 'bottom'];
    if (f.omitLower) return ['top', 'lower'];
    return separate;
  }

  // Keep the settings of any zone that disappears so restoring a rail is reversible.
  function changeZones(f, previous) {
    const memory = f.zoneMemory || {};
    previous.forEach((key,i) => { memory[key] = f.zones[i]; });
    f.zones = zoneKeys(f).map(key => {
      if (memory[key]) return memory[key];
      let parts = f.zones;
      if (key === 'upper') parts = [memory.top, memory.middle];
      if (key === 'lower') parts = [memory.middle, memory.bottom];
      const source = parts.find(z => z.layers || z.art);
      return {
        left:parts[0].left, right:parts[0].right, top:parts[0].top,
        bottom:parts[parts.length-1].bottom,
        checked:parts.some(z => z.checked), art:source?.art || '',
        ...(source?.layers ? {layers:clone(source.layers)} : {})
      };
    });
    for (const key of zoneKeys(f)) delete memory[key];
    if (Object.keys(memory).length) f.zoneMemory = memory;
    else delete f.zoneMemory;
  }

  // Store rail centres for compatibility. A change in the frame size or rail
  // width consumes the middle opening, leaving each end opening unchanged.
  function resizeFrame(change) {
    const f = frame();
    const top = () => f.height - f.top - f.upperRail/2;
    const bottom = () => f.bottom + f.lowerRail/2;
    const a = top(), b = bottom();
    change();
    if (!f.omitUpper && f.upperCenter != null) f.upperCenter += top() - a;
    if (!f.omitLower && f.lowerCenter != null) f.lowerCenter += bottom() - b;
  }
  function linkToSide(key, value) {
    for (const side of Object.keys(sides)) {
      frame()[side] = value;
      if (side !== key) fields[side].value = value ?? '';
    }
  }

  function numericFields(parent, labels, zone) {
    Object.entries(labels).forEach(([key, text]) => {
      const label = document.createElement('label');
      label.append(text);
      const input = document.createElement('input');
      input.type = 'number'; input.step = 'any'; input.min = zone || parent === 'edges' ? 0 : 0.5; input.max = 100000;
      input.id = (zone ? 'zone-' : 'frame-') + key;
      (zone ? zoneFields : fields)[key] = input;
      input.addEventListener('input', () => {
        const value = Number.isFinite(input.valueAsNumber) ? input.valueAsNumber : null;
        if (zone) {
          // Clearing a mixed field without entering a value leaves its distinct values intact.
          if (value === null && input.placeholder === 'Khác nhau') return;
          selected().forEach(z => { z[key] = value; });
          input.placeholder = '';
        } else resizeFrame(() => {
          if (parent === 'edges' && frame().linkEdges) linkToSide(key, value);
          else frame()[key] = value;
        });
        if (!zone && key === 'width') {
          pendingTotal = false;
          totalInput.value = displayWidth(totalWidth());
        }
        draw();
      });
      label.append(input);
      by(parent).append(label);
      const flag = railOptions[key];
      if (!flag) return;
      const side = key === 'upperRail' ? 'trên' : 'dưới';
      const option = document.createElement('label');
      option.className = 'omit-rail';
      option.title = 'Bỏ đố ' + side;
      const box = document.createElement('input');
      box.type = 'checkbox';
      box.id = flag;
      box.setAttribute('aria-label', option.title);
      box.onchange = () => {
        const f = frame();
        if (!f.zones.every(validInsets)) {
          box.checked = !!f[flag];
          message('Nhập đủ viền vùng hợp lệ trước khi thay đổi đố.', true);
          return;
        }
        const previous = zoneKeys(f);
        f[flag] = box.checked;
        for (const field of [key, key.replace('Rail','Center')]) {
          if (box.checked && !valid(f[field],.5)) f[field] = template[field];
        }
        changeZones(f, previous);
        refresh();
      };
      option.append(box, 'Bỏ ' + side);
      by('rail-options').append(option);
    });
  }
  numericFields('size', {width:'Rộng',height:'Cao',depth:'Dày'}, false);
  numericFields('edges', sides, false);
  numericFields('rails', {upperRail:'Bản đố trên',lowerRail:'Bản đố dưới'}, false);
  numericFields('insets', sides, true);
  by('link-edges').onchange = event => {
    const f = frame();
    f.linkEdges = event.target.checked;
    if (f.linkEdges) resizeFrame(() => linkToSide('left', f.left));
    draw();
  };
  const clearTop = by('clear-top'), clearBottom = by('clear-bottom'), clearMiddle = by('clear-middle');
  function setClearHeight(input, fromTop) {
    const f = frame();
    if (f.zones.length === 1) return;
    const zone = fromTop ? f.zones[0] : f.zones[f.zones.length-1];
    const rail = (fromTop ? !f.omitUpper : f.omitLower) ? 'upper' : 'lower';
    const span = input.valueAsNumber + zone.top + zone.bottom + f[rail+'Rail']/2;
    f[rail+'Center'] = Number.isFinite(span) ? (fromTop ? f.height - f.top - span : f.bottom + span) : null;
    draw();
  }
  clearTop.oninput = () => setClearHeight(clearTop,true);
  clearBottom.oninput = () => setClearHeight(clearBottom,false);
  function showHeights() {
    const f = frame(), heights = openings(f).map(r=>r[3]), count = heights.length;
    by('clear-heights').dataset.count = count;
    clearTop.parentElement.hidden = clearBottom.parentElement.hidden = count === 1;
    clearMiddle.parentElement.hidden = count === 2;
    by('auto-label').textContent = count === 1 ? 'Toàn bộ' : 'Giữa (tự tính)';
    const complete = (f.omitUpper || f.upperCenter != null) && (f.omitLower || f.lowerCenter != null);
    const show = (input, h) => {
      const value = h == null ? '' : String(+h.toFixed(6));
      if (input.value !== value && !input.matches(':focus')) input.value = value;
    };
    show(clearTop, (f.omitUpper ? f.lowerCenter : f.upperCenter) == null ? null : heights[0]);
    show(clearBottom, (f.omitLower ? f.upperCenter : f.lowerCenter) == null ? null : heights[count-1]);
    const auto = complete ? heights[count === 1 ? 0 : 1] : null;
    show(clearMiddle,auto);
    clearMiddle.classList.toggle('bad',auto != null && auto < .5);
  }
  function zoneChecks() {
    const checks = by('checks');
    checks.replaceChildren();
    names[frame().zones.length].forEach((name, j) => {
      const label = document.createElement('label'), box = document.createElement('input');
      box.type = 'checkbox'; box.id = 'check-' + j;
      box.onchange = () => { frame().zones[j].checked = box.checked; zoneView(); draw(); };
      label.append(box, name); checks.append(label);
    });
  }
  by('art').onchange = () => {
    selected().forEach(z => { z.art = by('art').value; delete z.layers; });
    zoneView(); draw();
  };
  fields.width.parentElement.title = 'Chiều rộng riêng của khung đang chọn';
  totalInput.oninput = () => {
    const total = totalInput.valueAsNumber;
    pendingTotal = !Number.isFinite(total) || total < n*.5 || total > n*100000;
    if (!pendingTotal) distribute(total);
    draw();
  };
  totalInput.onblur = () => {
    if (!pendingTotal) return;
    pendingTotal = false;
    totalInput.value = displayWidth(totalWidth());
    draw();
  };
  countInput.onchange = () => {
    const next = +countInput.value, current = frame(), total = totalWidth();
    if (next === n) return;
    if (total == null || total < next*.5 || total > next*100000) {
      countInput.value = n;
      message('Nhập lại chiều rộng tổng để chia đều cho '+next+' khung.',true);
      return;
    }
    // Keep the active design in view when reducing the count. Only visible
    // frames go to SketchUp. Hidden drafts stay available during this session.
    while (pool.length < next) {
      const extra = clone(current);
      for (const zone of [...extra.zones,...Object.values(extra.zoneMemory || {})]) {
        zone.art = ''; delete zone.layers;
      }
      pool.push(extra);
    }
    const keep = frames.slice(0,next);
    if (!keep.includes(current)) keep[next-1] = current;
    for (const f of pool) if (keep.length < next && !keep.includes(f)) keep.push(f);
    frames = pool.filter(f=>keep.includes(f));
    active = frames.indexOf(current);
    n = next;
    pendingTotal = false;
    distribute(total);
    refresh();
  };

  function zoneView() {
    frame().zones.forEach((z,j) => {
      const box = by('check-'+j);
      box.checked = z.checked; box.parentElement.classList.toggle('on', z.checked);
    });
    const zones = selected();
    Object.entries(zoneFields).forEach(([key,input]) => {
      const values = new Set(zones.map(z => z[key]));
      input.disabled = !zones.length;
      input.value = values.size === 1 ? (zones[0][key] ?? '') : '';
      input.placeholder = values.size > 1 ? 'Khác nhau' : '';
    });
    const art = by('art'), set = new Set(zones.map(z => z.art));
    art.disabled = !zones.length;
    art.value = set.size === 1 ? zones[0].art : '__mixed__';
    by('artLabel').style.display = (artwork ? zones.some(z=>z.art) : Object.keys(stock).length) ? '' : 'none';
    artwork?.sync();
  }

  function refresh() {
    joinFrames.disabled = n < 2;
    if (n < 2) joinFrames.checked = false;
    countInput.value = n;
    totalInput.min = n*.5;
    totalInput.max = n*100000;
    totalInput.value = displayWidth(totalWidth());
    by('current').textContent = 'Khung ' + (active+1);
    by('link-edges').checked = frame().linkEdges;
    Object.entries(fields).forEach(([k,input]) => { input.value = frame()[k] ?? ''; });
    fields.width.value = displayWidth(frame().width);
    for (const [key, flag] of Object.entries(railOptions)) {
      by(flag).checked = !!frame()[flag];
      fields[key].disabled = by(flag).checked;
    }
    by('tabs').replaceChildren();
    frames.slice(0,n).forEach((_,i) => {
      const button = document.createElement('button');
      button.type = 'button'; button.textContent = 'Khung ' + (i+1);
      button.classList.toggle('on', i === active); button.setAttribute('aria-pressed', String(i === active));
      button.onclick = () => { active = i; refresh(); };
      by('tabs').append(button);
    });
    zoneChecks(); zoneView(); draw();
  }

  function openings(f) {
    const spans = [];
    let top = f.height - f.top;
    if (!f.omitUpper) {
      spans.push([f.upperCenter + f.upperRail/2, top]);
      top = f.upperCenter - f.upperRail/2;
    }
    if (!f.omitLower) {
      spans.push([f.lowerCenter + f.lowerRail/2, top]);
      top = f.lowerCenter - f.lowerRail/2;
    }
    spans.push([f.bottom, top]);
    return spans.map(([base,cap],i) => {
      const z = f.zones[i], x = f.left + z.left, y = base + z.bottom;
      return [x,y,f.width - f.right - z.right - x,cap - z.top - y];
    });
  }
  function issue() {
    if (pendingTotal) return 'Nhập chiều rộng tổng hợp lệ cho '+n+' khung.';
    for (let i=0; i<n; i++) {
      const f = frames[i], label = 'Khung ' + (i+1);
      if (Object.keys(fields).some(k => !valid(f[k],.5) && !(k in sides && f[k] === 0))) return label + ' có kích thước chưa hợp lệ.';
      if (!f.zones.every(validInsets)) return label + ' có viền vùng chưa hợp lệ.';
      if (f.upperCenter == null || f.lowerCenter == null) return label + ' cần nhập đủ chiều cao lọt lòng.';
      const j = openings(f).findIndex(r => r[2] < .5 || r[3] < .5);
      if (j >= 0) return label + ', vùng ' + names[f.zones.length][j].toLowerCase() + ' phải còn ít nhất 0,5 mm theo mỗi chiều.';
    }
    return '';
  }
  function svgElement(tag, attrs, label) {
    const el = document.createElementNS(svgNS,tag);
    Object.entries(attrs).forEach(([k,v]) => el.setAttribute(k,v));
    if (label) el.textContent = label;
    by('drawing').append(el);
    return el;
  }
  function message(msg,bad) { by('message').textContent=msg; by('message').classList.toggle('bad',!!bad); }
  joinFrames.onchange = joinArt.onchange = () => draw();
  function draw() {
    showHeights();
    const invalid = issue(), svg = by('drawing');
    by('apply').disabled = busy || !!invalid;
    message(invalid, !!invalid);
    if (invalid) return;
    svg.replaceChildren();
    by('overall').textContent = ''; by('summary').textContent = '';
    const view = frames.slice(0,n);
    const width = view.reduce((s,f) => s+f.width, 0), height = Math.max(...view.map(f => f.height));
    const margin = Math.max(width,height)*.045;
    const labelSpace = Math.min(height*.075, width*.12);
    svg.setAttribute('viewBox', [-margin,-margin-labelSpace,width+2*margin,height+2*margin+labelSpace].join(' '));
    let offset = 0, calculating = false, artError = '', artWarning = '';
    view.forEach((f,i) => {
      svgElement('text',{x:offset+f.width/2,y:height-f.height-labelSpace*.28,'text-anchor':'middle',
        'font-size':Math.min(labelSpace*.7,f.width*.19),'font-weight':i===active?'700':'500',fill:'#294857',
        'data-f':i},'Khung '+(i+1));
      const openEdge = (joinFrames.checked && n > 1) || Object.keys(sides).some(side => f[side] === 0);
      svgElement('rect',{x:offset,y:height-f.height,width:f.width,height:f.height,fill:joinFrames.checked && n>1?'#916039':i===active?'#916039':'#ae8057',stroke:openEdge?'none':(i===active?'#286655':'#76583e'),'stroke-width':i===active?1.8:.8,'vector-effect':'non-scaling-stroke','data-f':i});
      const labels = names[f.zones.length];
      openings(f).forEach(([x,z,w,h],j) => {
        const chosen = i === active && f.zones[j].checked;
        const area = svgElement('rect',{x:offset+x,y:height-z-h,width:w,height:h,fill:chosen?'#d5eee0':'#fafbf7',stroke:openEdge?'none':'#667d6b','stroke-width':.6,'vector-effect':'non-scaling-stroke','data-f':i,'data-z':j});
        const title = document.createElementNS(svgNS,'title');
        title.textContent = 'Khung '+(i+1)+' · '+labels[j]+' · '+mm(w)+' × '+mm(h)+' mm';
        area.append(title);
        const zone = f.zones[j];
        const state = artwork?.paint(zone,offset+x,height-z-h,w,h,f.depth,svgElement);
        if (state?.warnings?.length) artWarning ||= 'Khung '+(i+1)+' · '+labels[j]+' — '+state.warnings.join(' ');
        if (state?.error) artError ||= 'Khung '+(i+1)+' · '+labels[j]+' — '+state.error;
        else if (state && !state.solids) calculating = true;
        if (zone.layers && !artwork) artError = 'Cần thư viện LOFIHOME để chỉnh họa tiết.';
        if (state?.paths || state?.raised?.length || (zone.art && artwork)) return;
        svgElement('text',{x:offset+x+w/2,y:height-z-h/2,'text-anchor':'middle','dominant-baseline':'central',
          fill:'#314c58','font-size':Math.min(w*.19,h*.24,height*.05),'pointer-events':'none'},labels[j]);
      });
      offset += f.width;
    });
    by('overall').textContent = 'Tổng thể ' + mm(width) + ' × ' + mm(height) + ' mm';
    const labels = names[frame().zones.length];
    by('summary').textContent = openings(frame()).map((r,j) => labels[j] + ' ' + mm(r[2]) + ' × ' + mm(r[3])).join('  ·  ') + ' mm';
    artwork?.refresh?.();
    if (artWarning && !artError && !calculating) message(artWarning,true);
    if (calculating || artError) {
      by('apply').disabled = true;
      message(artError || 'Đang tính họa tiết…',!!artError);
    }
  }
  by('drawing').onclick = e => {
    const i = e.target.dataset.f, z = e.target.dataset.z;
    if (i == null) return;
    if (+i !== active) { active = +i; refresh(); return; }
    if (z != null) { frame().zones[+z].checked = !frame().zones[+z].checked; zoneView(); draw(); }
  };
  by('apply').onclick = () => {
    if (busy || by('apply').disabled || issue()) return;
    const shown = frames.slice(0,n);
    let payload;
    joinNotice = '';
    try {
      payload = artwork ? artwork.payload(shown) : shown;
      if (joinArt.checked || (joinFrames.checked && n>1)) {
        payload = window.kdvJoin(payload,openings,joinArt.checked,joinFrames.checked && n>1);
        if (payload.some(f=>f._joined?.solids.length>1)) joinNotice = ' Còn phần rời, hãy kiểm tra các nét chưa chạm nhau.';
      }
      if (new Blob([JSON.stringify(payload)]).size > 7900000) throw Error('Hoa văn quá nhiều điểm. Hãy tăng cỡ mẫu hoặc giảm số chi tiết.');
    } catch (error) { message(error.message,true); return; }
    busy = true; by('apply').disabled = true;
    message('Đang dựng khung…');
    apply(payload);
  };
  return {
    init(data) {
      artwork?.dispose();
      artwork = window.createKdvArtwork?.({by,frame,openings,selected,draw});
      frames = data.frames; template = data.template; stock = data.art; editing = data.editing;
      joinArt.checked = !!frames[0].joinArt;
      joinFrames.checked = !!frames[0].joinFrames;
      for (const f of frames) { delete f.joinArt; delete f.joinFrames; }
      // Version 1.4 stored three separate zones even when a rail was omitted.
      for (const f of frames) {
        if (f.zones.length === 3 && (f.omitUpper || f.omitLower)) changeZones(f, separate);
      }
      n = frames.length; active = 0; busy = false;
      pool = frames.slice(); pendingTotal = false;
      const art = by('art');
      art.replaceChildren(new Option('Ô trống',''));
      const mixed = new Option('Khác nhau','__mixed__'); mixed.disabled = true; art.add(mixed);
      Object.entries(stock).forEach(([id,name]) => art.add(new Option(name,id)));
      by('apply').textContent = editing ? 'Cập nhật khung' : 'Tạo khung';
      refresh();
    },
    settings() {
      return frames.slice(0, n).map(f => ({
        ...clone(f),
        joinArt: joinArt.checked,
        joinFrames: joinFrames.checked && n > 1
      }));
    },
    saved(updateReady, hostMessage) {
      busy = false; editing = updateReady; by('apply').textContent = editing ? 'Cập nhật khung' : 'Tạo khung';
      draw(); message(hostMessage + joinNotice, !!joinNotice);
    },
    dispose() { artwork?.dispose(); },
    error(msg) { busy = false; if (frames.length) draw(); message(msg,true); }
  };
};

// Work in the same integer grid as LOFIHOME. Do the planar union before
// extruding so two coincident edges cannot turn into an internal face.
window.kdvJoin = function (frames, openings, joinArt, joinFrames) {
  'use strict';
  const C = window.ClipperLib, panel = window.LofiCNCPanel, geo = window.LofiCNCGeometry;
  if (!C || !panel || !geo) throw Error('Chưa nạp bộ nối hình LOFIHOME.');
  const point = (x,y) => ({X:Math.round(x*10000),Y:Math.round(y*10000)});
  const rect = ([x,y,w,h]) => [point(x,y),point(x+w,y),point(x+w,y+h),point(x,y+h)];
  function combine(a,b,op=C.ClipType.ctUnion) {
    const clip = new C.Clipper(C.Clipper.ioStrictlySimple), result = [];
    clip.AddPaths(a,C.PolyType.ptSubject,true);
    clip.AddPaths(b,C.PolyType.ptClip,true);
    if (!clip.Execute(op,result,C.PolyFillType.pftNonZero,C.PolyFillType.pftNonZero)) {
      throw Error('Không nối được đường bao. Kiểm tra viền và vị trí hoa văn.');
    }
    return result;
  }
  function addTouching(a,b,label) {
    const joined = combine(a,b);
    if (!a.length || !b.length || panel.parts(joined).length >= panel.parts(a).length + panel.parts(b).length) {
      throw Error(label);
    }
    return joined;
  }
  const snap = (v,length) => Math.abs(v)<=.0001 ? 0 : Math.abs(v-length)<=.0001 ? length : v;
  function artworkPaths(zone,[x,y,w,h]) {
    return zone._solids.flatMap(({mesh})=>mesh.loops.map((loop,j)=>{
      const ring = loop.map(([u,v])=>point(x+snap(u,w),y+snap(v,h)));
      if (C.Clipper.Orientation(ring) !== (j===0)) ring.reverse();
      return ring;
    }));
  }
  function makeFrame(f,i,offset) {
    const areas = openings(f).map(([x,y,w,h])=>[x+offset,y,w,h]);
    let paths = combine([rect([offset,0,f.width,f.height])],areas.map(rect),C.ClipType.ctDifference);
    if (joinArt) f.zones.forEach((zone,j)=>{
      if (!zone._solids?.length) return;
      const part = artworkPaths(zone,areas[j]);
      const name = areas.length===1 ? 'toàn bộ' : j===0 ? 'trên' : j===areas.length-1 ? 'dưới' : 'giữa';
      paths = addTouching(paths,part,'Khung '+(i+1)+', vùng '+name+': hoa văn chưa chạm khung. Chỉnh cỡ, vị trí hoặc bỏ chọn Nối hoa văn.');
      delete zone._solids;
    });
    return paths;
  }
  function meshes(paths,depth) {
    const parts = panel.solidParts(paths);
    if (!parts.length) throw Error('Không có vật liệu để nối khung.');
    if (parts.length>1024) throw Error('Quá nhiều phần rời. Hãy tăng cỡ mẫu.');
    return parts.map(({outer,holes})=>{
      if (outer.length+holes.reduce((n,h)=>n+h.length,0)>35000)
        throw Error('Đường nối quá nhiều điểm. Hãy tăng cỡ mẫu hoặc nối riêng từng khung.');
      const mesh = geo.triangulate(outer,holes);
      return {mesh,z:0,depth};
    });
  }
  const result = frames.map(f=>({...f,zones:f.zones.map(z=>({...z}))}));
  for (const f of result) {
    if (joinArt) f.joinArt = true;
    if (joinFrames) f.joinFrames = true;
    if (joinArt && f.zones.some(z=>z.art)) throw Error('Hãy chọn lại hoa văn cũ từ thư viện để nối với khung.');
  }
  for (let first=0;first<result.length;) {
    const f = result[first];
    if (!joinFrames && !f.zones.some(z=>z._solids?.length)) {first++;continue;}
    let paths = makeFrame(f,first,0), width=f.width, end=first+1;
    // Neighbouring frames of different thickness are joined as stepped solids
    // in SketchUp. Each run with the same thickness needs only one extrusion.
    while (joinFrames && end<result.length && result[end].depth===f.depth) {
      const next = makeFrame(result[end],end,width);
      paths = addTouching(paths,next,'Khung '+end+' và '+(end+1)+' chưa có cạnh tiếp xúc để nối.');
      width += result[end].width;
      end++;
    }
    f._joined = {count:end-first,solids:meshes(paths,f.depth)};
    first=end;
  }
  return result;
};
