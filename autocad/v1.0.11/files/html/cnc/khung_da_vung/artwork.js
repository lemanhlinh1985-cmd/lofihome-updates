// The library already provides these scripts. The context-menu editor loads
// the same local engine so edited groups use the same contours and units.
window.loadKdvEngine = async function (root) {
  if (window.LofiSpecialFramePatterns) return;
  const base = document.createElement('base');
  base.href = root;
  document.head.prepend(base);
  const files = ['vendor/earcut.min.js','geometry.js','source_catalog.js','source_menu_defaults.js',
    'uniform_index.js','vendor/clipper.js','panel_border.js','../line_cleanup_geometry.js',
    'panel_smoothing.js','insert_ring.js','item_clearance.js','panel_geometry.js','panel_spacing.js','special_frame_patterns.js'];
  for (const file of files) {
    await new Promise((resolve,reject) => {
      const script = document.createElement('script');
      script.src = file;
      script.onload = resolve;
      script.onerror = () => reject(Error('Không nạp được thư viện LOFIHOME. ' + file));
      document.head.append(script);
    });
  }
};

window.createKdvArtwork = function (editor) {
  'use strict';
  const {by, frame, openings, selected, draw} = editor;
  const engine = window.LofiSpecialFramePatterns;
  if (!engine || !window.LofiOriginalCNCCatalog?.length) return null;
  const entries = new Map(window.LofiOriginalCNCCatalog.map(item => [item.id,item]));
  const categories = {geometry:'Hình học', inserts:'Họa tiết chèn', trims:'Diềm', borders:'Chạy viền', cutouts:'Đục tấm'};
  const layerOf = {geometry:'pattern', inserts:'insert', trims:'insert', borders:'border', cutouts:'cut'};
  const categoryOf = id => {
    if (engine.supportsBorder(id)) return 'borders';
    if (engine.supportsInsert(id)) return id.startsWith('inserts__diem_') ? 'trims' : 'inserts';
    if (engine.supportsCut(id)) return 'cutouts';
    if (engine.supports(id)) return 'geometry';
  };
  const fold = text => text.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g,'').replace(/đ/g,'d');
  const tools = by('artTools'), groups = by('artGroups'), details = by('artDetails');
  const gallery = by('artGallery'), cards = by('artCards'), search = by('gallerySearch'), title = by('galleryName');
  const close = by('closeGallery');
  const host = document.querySelector('#originalLibrary .original-browser');
  const previews = new WeakMap();
  const pending = new Set();
  let category = '', panel, disposed = false;
  tools.hidden = false;
  if (host) {
    panel = document.createElement('div');
    panel.id = 'kdvGalleryPanel';
    const shadow = panel.attachShadow({mode:'open'});
    const style = document.createElement('style');
    style.textContent = tools.getRootNode().querySelector('style').textContent +
      '#artGallery{height:100%;max-height:none;margin:0}#artCards{flex:1;grid-template-columns:repeat(2,minmax(0,1fr))}';
    shadow.append(style, gallery);
    host.append(panel);
  }
  function showGallery(show) {
    gallery.hidden = !show;
    if (panel) {
      panel.hidden = !show;
      host.classList.toggle('kdv-picking', show);
    }
  }
  showGallery(false);
  close.onclick = () => { showGallery(false); sync(); };

  function layer(zone) {
    const item = zone.layers?.[layerOf[category]];
    return item && categoryOf(item.id) === category ? item : null;
  }
  function artworkURL(item, thumbnail) {
    if (thumbnail && window.LofiUniformInsertIndex?.[item.id]) return 'uniform/' + item.id + '.webp';
    return item.preview_url || '../../cnc_source_198/' + item.preview;
  }
  const inserts = createKdvInserts({...editor,entries,engine,categoryOf,details,sync,previews});
  function choose(item) {
    if(category==='inserts'){
      try{inserts.pick(item.id)}catch(e){inserts.report(e)}
      return;
    }
    const f = frame(), rects = openings(f);
    f.zones.forEach((zone,j) => {
      if (!zone.checked || layer(zone)?.id === item.id) return;
      const [, ,w,h] = rects[j];
      const kind = layerOf[category];
      let settings;
      if (kind === 'pattern') {
        settings = {scale:engine.defaultScale,angle:0,offsetX:0,offsetY:0,web:0};
      } else if (kind === 'border') {
        const {width,module,gap} = engine.borderDefaults(item.id,w,h,!!zone.layers?.pattern);
        settings = {width,module,gap};
      } else {
        const size = kind === 'cut' ? engine.cutDefaults(item.id,w,h) : engine.insertDefaults(item.id,w,h);
        settings = {width:+size.width.toFixed(3),height:+size.height.toFixed(3),dx:0,dy:0,angle:0,lock:true,mirror:false};
      }
      zone.art = '';
      if (!zone.layers) zone.layers = {};
      zone.layers[kind] = {id:item.id,settings};
    });
    sync(); draw();
  }
  function list() {
    const query = fold(search.value.trim());
    const order = window.LofiCNCMenuDefaults?.order?.[category] || [];
    const rank = new Map(order.map((key,i) => [key,i]));
    const items = [...entries.values()].filter(item => categoryOf(item.id) === category &&
      fold(item.name + ' ' + item.id).includes(query));
    items.sort((a,b) => (rank.get(a.id) ?? Infinity) - (rank.get(b.id) ?? Infinity));
    title.textContent = categories[category] + ' (' + items.length + ')';
    const fragment = document.createDocumentFragment();
    for (const item of items) {
      const button = document.createElement('button');
      button.type = 'button';
      button.dataset.key = item.id;
      const image = document.createElement('img');
      image.loading = 'lazy'; image.alt = ''; image.src = artworkURL(item,true);
      button.append(image,item.name);
      button.onclick = () => choose(item);
      fragment.append(button);
    }
    if (!items.length) {
      const empty = document.createElement('p');
      empty.textContent = 'Không tìm thấy mẫu.';
      fragment.append(empty);
    }
    cards.replaceChildren(fragment);
    cards.scrollTop = 0;
    highlight();
  }
  function highlight() {
    const ids = new Set(selected().map(z => (category==='inserts'?inserts.active(z):layer(z))?.id));
    for (const button of cards.children) {
      if (button.dataset.key) button.setAttribute('aria-pressed', String(ids.has(button.dataset.key)));
    }
  }
  search.oninput = list;
  for (const [key, name] of Object.entries(categories)) {
    const button = document.createElement('button');
    button.type = 'button'; button.textContent = name; button.dataset.category = key;
    button.onclick = () => {
      const same = category === key;
      category = key;
      if (!same || gallery.hidden) { search.value = ''; list(); }
      showGallery(!same || gallery.hidden);
      sync();draw();
    };
    groups.append(button);
  }

  function removeLayer() {
    for (const zone of selected()) {
      if (!layer(zone)) continue;
      delete zone.layers[layerOf[category]];
      if (!Object.keys(zone.layers).length) delete zone.layers;
    }
    sync(); draw();
  }
  function edit(items) {
    const name = by('sample-name'), remove = by('remove-sample');
    name.hidden = remove.hidden = false;
    const ids = new Set(items.map(item => item.id));
    name.textContent = ids.size === 1 ? entries.get(items[0].id)?.name || items[0].id : 'Nhiều mẫu';
    name.title = name.textContent;
    remove.onclick = removeLayer;
    const grid = document.createElement('div'), flags = document.createElement('div');
    grid.className = 'grid art-values'; flags.className = 'art-flags';
    const fields = {};
    function show(key) {
      const values = new Set(items.map(item => item.settings[key]));
      const input = fields[key];
      if (input.type === 'checkbox') {
        input.indeterminate = values.size !== 1;
        input.checked = values.size === 1 && items[0].settings[key];
      } else {
        input.value = values.size === 1 ? items[0].settings[key] : '';
        input.placeholder = values.size === 1 ? '' : 'Khác nhau';
      }
    }
    function add(key,labelText,min,max) {
      const flag = min === undefined;
      const label = document.createElement('label'), input = document.createElement('input');
      input.type = flag ? 'checkbox' : 'number';
      input.id = 'art-' + key;
      if (flag) label.append(input,labelText);
      else {
        input.min = min; input.max = max; input.step = 'any';
        label.append(labelText,input);
      }
      fields[key] = input;
      show(key);
      input.oninput = () => {
        input.setCustomValidity('');
        if (!flag && (!input.value || !input.validity.valid)) {
          input.setCustomValidity('Nhập giá trị từ ' + min + ' đến ' + max + '.');
          by('apply').disabled = true;
          return;
        }
        const other = key === 'width' ? 'height' : key === 'height' ? 'width' : null;
        for (const {settings} of items) {
          const value = flag ? input.checked : input.valueAsNumber;
          if (other && settings.lock) settings[other] = +(settings[other]*value/settings[key]).toFixed(3);
          settings[key] = value;
        }
        if (other && fields[other]) show(other);
        draw();
      };
      input.onblur = () => {
        if (input.validity.valid) return;
        input.setCustomValidity(''); show(key); draw();
      };
      (flag ? flags : grid).append(label);
    }
    if (category === 'borders') {
      add('width','Bề rộng (mm)',.1,10000); add('module','Cỡ mẫu (mm)',.1,10000); add('gap','Khe (mm)',.1,1000);
    } else {
      if (category === 'geometry') {
        grid.classList.add('geometry-values');
        add('scale','Cỡ mẫu',20,3000); add('web','Bù nét',-30,30);
        add('offsetX','Dịch X',-10000,10000); add('offsetY','Dịch Y',-10000,10000);
      } else {
        add('width','Rộng (mm)',5,10000); add('height','Cao (mm)',5,10000);
        add('dx','Dịch X (mm)',-10000,10000); add('dy','Dịch Y (mm)',-10000,10000);
        add('lock','Giữ tỷ lệ'); add('mirror','Lật ngang');
      }
      add('angle','Xoay (°)',-360,360);
      const center = document.createElement('button');
      center.type = 'button'; center.textContent = 'Căn giữa';
      center.onclick = () => {
        for (const {settings} of items) {
          if (category === 'geometry') settings.offsetX = settings.offsetY = 0;
          else settings.dx = settings.dy = 0;
        }
        sync(); draw();
      };
      (category === 'geometry' ? grid : flags).append(center);
    }
    details.append(grid);
    if (flags.childElementCount) details.append(flags);
  }
  function sync() {
    const zones = selected();
    if (!zones.length) showGallery(false);
    const active = new Set(zones.flatMap(z => Object.values(z.layers || {}).map(item => categoryOf(item.id))));
    if (gallery.hidden && active.size && !active.has(category)) category = [...active][0];
    for (const button of groups.children) {
      const key = button.dataset.category;
      button.disabled = !zones.length;
      button.classList.toggle('has-art', active.has(key));
      button.setAttribute('aria-pressed',String(key === category && (!gallery.hidden || active.has(key))));
    }
    details.replaceChildren();
    const sampleName = by('sample-name');
    sampleName.hidden = by('remove-sample').hidden = true;
    const settings = by('artSettings'), sample = by('artSample');
    settings.hidden = sample.hidden = true;
    inserts.updateBar(false);
    if (!category || !zones.length) return;
    const items = zones.map(layer).filter(Boolean);
    if (category === 'inserts') {
      inserts.show();
      inserts.updateBar(true);
    } else if (items.length) {
      edit(items);
    }
    if (details.childElementCount) {
      by('artSettingsTitle').textContent = categories[category];
      settings.hidden = false;
      sample.hidden = sampleName.hidden;
    }
    if (!gallery.hidden) highlight();
  }

  function options(zone,w,h,depth) {
    const {pattern,insert,border,cut} = zone.layers;
    const values = {width:w,height:h,depth,...pattern?.settings};
    if (border) {
      values.border = border.id;
      values.borderSettings = border.settings;
    }
    for (const [kind,item] of Object.entries({insert,cut})) {
      if (!item) continue;
      const {dx,dy,...settings} = item.settings;
      values[kind] = item.id;
      values[kind+'Settings'] = {...settings,x:w/2+dx,y:h/2+dy};
    }
    return values;
  }
  function preview(zone,w,h,depth) {
    const signature = JSON.stringify([zone.layers,w,h,depth]);
    const old = previews.get(zone);
    if (old?.signature === signature) return old;
    if (old) { clearTimeout(old.timer); pending.delete(old.timer); }
    const current = {signature};
    const values = options(zone,w,h,depth);
    const insert = inserts.rootOf(zone);
    const pattern = zone.layers.pattern?.id || '';
    previews.set(zone,current);
    current.timer = setTimeout(async () => {
      pending.delete(current.timer);
      try {
        const result = insert ? await inserts.build(pattern,values,insert) : await engine.build(pattern,values,true);
        if (!result?.solids.length) throw Error('Mẫu không tạo được nét trong vùng này.');
        current.warnings=result.warnings||[];
        current.paths = result.paths.join('');
        current.raised = result.raisedPaths || [];
        current.solids = result.solids.map(({mesh,z,depth}) => ({mesh,z,depth}));
      } catch (error) { current.error = error.message; }
      if (!disposed && previews.get(zone) === current) draw();
    },120);
    pending.add(current.timer);
    return current;
  }
  function paint(zone,x,y,w,h,depth,svg) {
    if (!zone.layers) {
      const item = entries.get(zone.art);
      if (item) svg('image',{x,y,width:w,height:h,href:artworkURL(item,false),'pointer-events':'none'});
      return null;
    }
    const state = preview(zone,w,h,depth);
    if (state.paths) svg('path',{d:state.paths,transform:'translate('+x+' '+y+')',
      fill:'#855730','fill-rule':'evenodd','pointer-events':'none'});
    for(const d of state.raised||[]) svg('path',{d,transform:'translate('+x+' '+y+')',
      fill:'#bf8037','fill-rule':'evenodd','pointer-events':'none'});
    if(state.solids && category==='inserts')inserts.overlay(zone,x,y,w,h);
    return state;
  }
  function payload(frames) {
    return frames.map(f => ({...f,zones:f.zones.map(zone => {
      if (!zone.layers) return zone;
      const state = previews.get(zone);
      if (!state?.solids) throw Error('Chờ tính xong họa tiết rồi thử lại.');
      const base=state.solids.filter(s=>!s.z),raised=state.solids.filter(s=>s.z);
      return {...zone,...(base.length?{_solids:base}:{}),...(raised.length?{_raised:raised}:{})};
    })}));
  }
  function dispose() {
    disposed = true;inserts.dispose();
    pending.forEach(timer => clearTimeout(timer));
    showGallery(false); panel?.remove();
  }
  return {sync,paint,payload,dispose,refresh:()=>{if(category==='inserts') inserts.refresh()}};
};


/* The panel engine handles inlay, cutouts, rim offsets and cutter clearance.
   Distances in this editor are relative to each selected clear opening. */
function createKdvInserts({frame,openings,selected,entries,engine,categoryOf,details,sync,draw,by,previews}) {

  const P=window.LofiCNCPanel, S=window.LofiPanelSpacing, loading=new Map();
  const all=root=>root ? [root,...(root.extras||[])] : [];
  const rootOf=z=>categoryOf(z.layers?.insert?.id||'')==='inserts' ? z.layers.insert : null;
  const rnd=n=>+n.toFixed(3);
  const defaultValues={depth:5,mode:'inlay',rim_adjust:0,gap_on:false,inner_gap:6.1,inner_gap_scope:'rim',inner_gap_bridge:6.1};
  const value=(item,k)=>item.settings[k]??(k==='even_insert'?!!engine.supportsEvenInsert(item.id):defaultValues[k]);
  function native(item,w,h,i) {
    const s=item.settings;
    const data={id:item.id,uid:'kdv'+i,x:w/2+s.dx,y:h/2+s.dy,width:s.width,height:s.height,
      angle:s.angle,lock:s.lock,mirror:s.mirror,mode:value(item,'mode'),depth:value(item,'depth'),rim_adjust:value(item,'rim_adjust')};
    if (value(item,'even_insert')) data.even_insert=true;
    if (s.inner_rim_mm!=null) Object.assign(data,{inner_rim_mm:s.inner_rim_mm,inner_scale:true});
    if (s.outer_rim_mm!=null) data.outer_rim_mm=s.outer_rim_mm;
    if (s.gap_on) {
      data.inner_gap=value(item,'inner_gap');data.inner_gap_scope=value(item,'inner_gap_scope');
      if (data.inner_gap_scope==='rim') data.inner_gap_bridge=value(item,'inner_gap_bridge');
    }
    return data;
  }
  async function load(id,folder) {
    if (!entries.has(id) || !/^[\w-]+$/.test(id)) throw Error('Không có mẫu này trong thư viện.');
    const path=folder+'/'+id+'.js';
    if (!loading.has(path)) loading.set(path,new Promise((resolve,reject)=>{
      const script=document.createElement('script');script.src=path;
      script.onload=()=>{script.remove();resolve()};
      script.onerror=()=>{script.remove();reject(Error('Không nạp được '+entries.get(id).name))};
      document.head.append(script);
    }).finally(()=>loading.delete(path)));
    await loading.get(path);
  }
  // Match the phase of the single-pattern editor when composing multiple inserts.
  function placePattern(c,assets,key,v) {
    const src=assets[key], {width:w,height:h,scale,offsetX,offsetY,angle}=v;
    c.angle=angle;
    if (src.full_panel || engine.isFullPanel(key)) {
      let shape=src;
      if (src.photo33_grid) {
        const preset={...entries.get(key).panel_preset,frame:0,offset_x:0,weld:false};
        const result=P.build(preset,{[key]:src},false);
        shape={width:result.width,height:result.height,parts:result.solids.map(({loops:[outer,...holes]})=>({outer,holes}))};
      }
      const factor=Math.min(w/shape.width,h/shape.height)*scale/engine.defaultScale;
      const fit=loop=>loop.map(([x,y])=>[w/2+(x-shape.width/2)*factor,h/2+(y-shape.height/2)*factor]);
      Object.assign(c,{full_panel:true,outline:'custom',custom_outer:[[0,0],[w,0],[w,h],[0,h]],offset_x:offsetX,offset_y:offsetY});
      assets[key]={full_panel:true,width:w,height:h,parts:shape.parts.map(p=>({outer:fit(p.outer),holes:p.holes.map(fit)}))};
      return;
    }
    const cell=src.repeat_cell||src, a=angle*Math.PI/180, cos=Math.cos(a),sin=Math.sin(a);
    const phase=(span,pitch)=>Math.max(1,Math.round(span/pitch))%2 ? -pitch/2 : 0;
    const pitch=scale*cell.height/cell.width;
    const u=key==='patterns__vach_032'?0:phase(w*Math.abs(cos)+h*Math.abs(sin),scale);
    const v0=phase(h*Math.abs(cos)+w*Math.abs(sin),pitch);
    c.offset_x=offsetX+u*cos-v0*sin;c.offset_y=offsetY+u*sin+v0*cos;
    if(Math.max(Math.abs(c.offset_x),Math.abs(c.offset_y))>10000) {
      const wrap=(q,t)=>q-t*Math.round(q/t);
      const x=wrap(c.offset_x*cos+c.offset_y*sin,scale), y=wrap(c.offset_y*cos-c.offset_x*sin,pitch);
      c.offset_x=x*cos-y*sin;c.offset_y=x*sin+y*cos;
    }
  }
  async function build(key,v,root) {
    const {width:w,height:h,depth,border,cut}=v;
    const items=all(root).map((it,i)=>native(it,w,h,i));
    const keys=[...new Set([key,border,...items.map(t=>t.id),cut].filter(Boolean))];
    const assets={};
    await Promise.all(keys.map(async id=>{
      if(!window.LofiCNCShapes?.[id]) await load(id,'source_shapes');
      const asset=window.LofiCNCShapes?.[id];
      if(!asset) throw Error('Chưa nạp được đường bao họa tiết.');
      if(items.some(t=>t.id===id&&t.even_insert)&&!asset.even) await load(id,'uniform');
      assets[id]=asset;
    }));
    const c={id:keys[0],width:w,height:h,thickness:1,_region_local:true,mode:(key||border)?'pattern':cut?'solid':'frameless',
      outline:'rectangle',frame:0,equal_margins:false,left:0,right:0,top:0,bottom:0,weld:false,
      module:v.scale||engine.defaultScale,bar_adjust:v.web||0,full_panel:false,items};
    if(key) placePattern(c,assets,key,v);
    if(border) c.border=window.LofiCNCBorder.normalize({...engine.borderDefaults(border,w,h,!!key),...v.borderSettings,
      id:border,center_mode:key?'inherit':cut?'solid':'hollow'});
    if(cut) items.push({...engine.cutDefaults(cut,w,h),...v.cutSettings,id:cut,mode:'cut'});
    const result=P.build(c,assets,true), paths=[],raisedPaths=[];
    const solids=result.solids.map(row=>{
      if(c.mode==='frameless' && row.loops.some(loop=>loop.some(([x,y])=>x<-.001||y<-.001||x>w+.001||y>h+.001)))
        throw Error('Họa tiết vượt vùng. Chỉnh lại kích thước hoặc khoảng cách mép.');
      const raised=row.z>0 || (c.mode==='frameless'&&items.some(t=>t.uid===row.item_uid&&t.mode==='raised'));
      const path=row.loops.map(loop=>window.LofiCNCGeometry.path(loop.map(([x,y])=>[x,h-y]))).join('');
      (raised?raisedPaths:paths).push(path);
      return {mesh:row.mesh,z:raised?depth:0,depth:raised?row.depth:depth};
    });
    return {solids,paths,raisedPaths,warnings:result.clearance_warnings||[]};
  }
  let indices = [0], focus = null, selectionZone = null, refresh = () => {};

  // These outlines are drawn separately from the solid paths and never exported.
  const drawing=by('drawing'), NS='http://www.w3.org/2000/svg';
  let bar=null,drag=null,enabled=false;
  function inSelection(zone) {
    return selectionZone === null || selectionZone === zone;
  }
  function chooseIndices(next, zone = selectionZone) {
    indices = next;
    selectionZone = zone;
    sync();
    draw();
  }
  function toggle(i, extend, zone = selectionZone) {
    const previous = inSelection(zone) ? indices : [];
    const next = !extend ? [i] : previous.includes(i) ? previous.filter(j => j !== i) : [...previous, i];
    chooseIndices(next, zone);
  }
  function dropChosen() {
    if (!indices.length) return;
    updateLists(targets().filter(t => inSelection(t.z)), t => t.list.filter((_, i) => !indices.includes(i)), () => []);
  }
  function updateBar(on){
    enabled=on;
    if(!drawing)return;
    if(!bar){
      bar=document.createElement('div');bar.id='ins-selection';bar.hidden=true;
      bar.innerHTML='<span role="status"></span><button type="button" id="ins-all">Chọn tất cả</button><button type="button" id="ins-none">Bỏ chọn</button><button type="button" id="ins-remove">Xóa đã chọn</button><details><summary>Hướng dẫn</summary><small>Bấm vào hình để chọn. Giữ Shift và bấm để chọn nhiều hình. Kéo hình để di chuyển trong vùng. Nhấn Esc để hủy kéo hoặc bỏ chọn. Phím Delete xóa hình đang chọn.</small></details>';
      drawing.after(bar);drawing.setAttribute('tabindex','0');
      by('ins-all').onclick = () => chooseIndices(Array.from({length:Math.max(...targets().map(t => t.list.length))}, (_, i) => i), null);
      by('ins-none').onclick=()=>chooseIndices([]);
      by('ins-remove').onclick=dropChosen;
      drawing.addEventListener('pointerdown',startDrag);
      drawing.addEventListener('pointermove',moveDrag);
      drawing.addEventListener('pointerup',release);
      drawing.addEventListener('pointercancel',cancel);
      drawing.addEventListener('lostpointercapture',cancel);
      drawing.addEventListener('keydown',keyPress);
      window.addEventListener('blur',cancel);
    }
    const ts=on?targets():[];
    bar.hidden=!ts.some(t=>t.list.length);
    if(bar.hidden)return;
    const count = ts.filter(t => inSelection(t.z)).reduce((sum,t) => sum + indices.filter(i => t.list[i]).length, 0);
    bar.firstElementChild.textContent=count?'Đã chọn '+count+' họa tiết':'Chưa chọn họa tiết';
    by('ins-none').disabled=by('ins-remove').disabled=!count;
  }
  function dispose(){
    if(!bar)return;
    drawing.removeEventListener('pointerdown',startDrag);
    drawing.removeEventListener('pointermove',moveDrag);
    drawing.removeEventListener('pointerup',release);
    drawing.removeEventListener('pointercancel',cancel);
    drawing.removeEventListener('lostpointercapture',cancel);
    drawing.removeEventListener('keydown',keyPress);
    window.removeEventListener('blur',cancel);
    bar.remove();drag=null;
  }
  function overlay(z,x,y,w,h){
    if(!enabled||!z.checked||!frame().zones.includes(z))return;
    const list=all(rootOf(z));if(!list.length)return;
    const add=(parent,tag,attrs)=>{
      const node=document.createElementNS(NS,tag);
      for(const k in attrs)node.setAttribute(k,attrs[k]);
      parent.append(node);return node;
    };
    const layer=add(drawing,'svg',{x,y,width:w,height:h,overflow:'hidden','pointer-events':'none','data-insert-zone':frame().zones.indexOf(z)});
    list.forEach((it,i)=>{
      const item=native(it,w,h,i),asset=window.LofiCNCShapes?.[it.id];
      if(!asset)return;
      let src;
      try {src=P.itemDisplaySource(item,asset)} catch(_){return}
      const label=entries.get(it.id)?.name||it.id;
      const picked = inSelection(z) && indices.includes(i);
      const g=add(layer,'g',{'data-insert-index':i,tabindex:0,role:'button','aria-label':label,'aria-pressed':picked,
        transform:'translate('+item.x+' '+(h-item.y)+') rotate('+(-item.angle)+') scale('+(item.mirror?-1:1)+' 1)'});
      const title=add(g,'title',{});title.textContent=label+' · Kéo để di chuyển, Shift + bấm để chọn nhiều';
      let l=Infinity,t=Infinity,r=-Infinity,b=-Infinity;
      for(const part of src.parts){
        const pts=part.outer.map(([a,q])=>{
          const u=(a/src.width-.5)*item.width,v=(.5-q/src.height)*item.height;
          l=Math.min(l,u);r=Math.max(r,u);t=Math.min(t,v);b=Math.max(b,v);
          return rnd(u)+','+rnd(v);
        });
        add(g,'polygon',{points:pts.join(' '),fill:'transparent','pointer-events':'all',class:'ins-hit'});
      }
      if(picked&&Number.isFinite(l+t+r+b)){
        add(g,'rect',{x:l,y:t,width:r-l,height:b-t,fill:'none',stroke:'#1681ff','stroke-width':1.8,
          'vector-effect':'non-scaling-stroke','pointer-events':'none','data-selection-box':i});
      }
    });
  }
  function startDrag(e){
    const g=e.target.closest('[data-insert-index]');
    if(!enabled||!g||e.button!==0||e.isPrimary===false||drag)return;
    const i=+g.dataset.insertIndex,layer=g.parentNode;
    const obj=targets().find(t=>t.z===frame().zones[+layer.dataset.insertZone]);
    if(!obj?.list[i])return;
    const matrix=drawing.getScreenCTM();if(!matrix)return;
    const extend=e.shiftKey||e.ctrlKey;
    const previous = inSelection(obj.z) ? indices.filter(index => obj.list[index]) : [];
    const pick = previous.includes(i) ? previous : extend ? [...previous, i] : [i];
    e.preventDefault();drawing.focus({preventScroll:true});
    drag={id:e.pointerId,x:e.clientX,y:e.clientY,i,extend,pick,layer,obj,matrix,dx:0,dy:0};
    try{drawing.setPointerCapture(e.pointerId)}catch(_){drag=null}
  }
  function moveDrag(e){
    const d=drag;
    if(!d||d.id!==e.pointerId)return;
    if(!d.layer.isConnected||!(e.buttons&1))return cancel();
    const mx=e.clientX-d.x,my=e.clientY-d.y;
    if(!d.ghost&&Math.hypot(mx,my)<4)return;
    if(!d.ghost){
      const {w,h,list}=d.obj;
      d.l=-Infinity;d.r=Infinity;d.t=-Infinity;d.b=Infinity;
      const ghost=document.createElementNS(NS,'g');ghost.setAttribute('class','ins-ghost');
      try{
        for(const i of d.pick){
          const it=list[i],box=S.bounds(native(it,w,h,i),window.LofiCNCShapes[it.id]);
          d.l=Math.max(d.l,-box.x0);d.r=Math.min(d.r,w-box.x1);
          d.t=Math.max(d.t,box.y1-h);d.b=Math.min(d.b,box.y0);
          const clone=d.layer.querySelector('[data-insert-index="'+i+'"]').cloneNode(true);
          clone.removeAttribute('data-insert-index');clone.removeAttribute('tabindex');ghost.append(clone);
        }
        if(d.l>d.r+.001||d.t>d.b+.001)throw Error('Giảm kích thước họa tiết trước khi kéo.');
      }catch(err){report(err);return cancel()}
      d.layer.append(ghost);d.ghost=ghost;by('apply').disabled=true;
    }
    const inv=d.matrix.inverse();
    d.dx=rnd(Math.max(d.l,Math.min(d.r,inv.a*mx+inv.c*my)));
    d.dy=rnd(Math.max(d.t,Math.min(d.b,inv.b*mx+inv.d*my)));
    d.ghost.setAttribute('transform','translate('+d.dx+' '+d.dy+')');e.preventDefault();
  }
  function endDrag(){
    const d=drag;drag=null;d.ghost?.remove();
    if(drawing.hasPointerCapture(d.id))drawing.releasePointerCapture(d.id);
    return d;
  }
  function release(e){
    if(!drag||e.pointerId!==drag.id)return;
    const d=endDrag();
    if(!enabled||!d.layer.isConnected){draw();return}
    if(!d.ghost){toggle(d.i,d.extend,d.obj.z);return}
    for(const i of d.pick){
      const s=d.obj.list[i].settings;s.dx=rnd(s.dx+d.dx);s.dy=rnd(s.dy-d.dy);
    }
    chooseIndices(d.pick, d.obj.z);
  }
  function cancel(){if(drag){endDrag();draw()}}
  function keyPress(e){
    if(!enabled||bar.hidden)return;
    if(e.key==='Escape')drag?cancel():chooseIndices([]);
    else if(drag)return;
    else if(e.key==='Delete'||e.key==='Backspace')dropChosen();
    else if((e.ctrlKey||e.metaKey)&&e.key.toLowerCase()==='a')by('ins-all').click();
    else if ((e.key === 'Enter' || e.key === ' ') && e.target.dataset.insertIndex != null) {
      const zone = frame().zones[+e.target.parentNode.dataset.insertZone];
      if (zone?.checked) toggle(+e.target.dataset.insertIndex, e.shiftKey, zone);
    }
    else return;
    e.preventDefault();e.stopPropagation();drawing.focus({preventScroll:true});
  }

  function targets(){
    const f=frame(),rects=openings(f);
    return selected().map(z=>{
      const [,,w,h]=rects[f.zones.indexOf(z)],root=rootOf(z);
      return {z,w,h,root,list:all(root)};
    });
  }
  function assign(t,list) {
    if(list.length+(t.z.layers?.cut?1:0)>24) throw Error('Mỗi vùng nhận tối đa 24 hình chèn và hình đục.');
    if(!list.length){
      if(t.z.layers){delete t.z.layers.insert;if(!Object.keys(t.z.layers).length) delete t.z.layers;}
      return;
    }
    t.z.art='';t.z.layers=t.z.layers||{};
    const [first,...extras]=list.map(({id,settings})=>({id,settings}));
    if(extras.length) first.extras=extras;
    t.z.layers.insert=first;
  }
  function updateLists(ts, make, select) {
    if (!ts.length) return;
    const lists = ts.map(make);
    if (lists.some((list, j) => list.length + (ts[j].z.layers?.cut ? 1 : 0) > 24)) {
      throw Error('Mỗi vùng nhận tối đa 24 hình chèn và hình đục.');
    }
    ts.forEach((t, j) => assign(t, lists[j]));
    indices = select(lists);
    focus = selected()[0];
    sync();
    draw();
  }

  function occupiedBounds(item, t, i) {
    const pose = native(item, t.w, t.h, i);
    const asset = window.LofiCNCShapes?.[item.id];
    if (asset) {
      try { return S.bounds(pose, asset); } catch (_) { /* Use nominal dimensions while the shape is loading. */ }
    }
    const angle = pose.angle * Math.PI / 180;
    const x = (Math.abs(Math.cos(angle)) * pose.width + Math.abs(Math.sin(angle)) * pose.height) / 2;
    const y = (Math.abs(Math.sin(angle)) * pose.width + Math.abs(Math.cos(angle)) * pose.height) / 2;
    return { x0:pose.x - x, x1:pose.x + x, y0:pose.y - y, y1:pose.y + y };
  }

  function placeInsert(id, t) {
    const size = engine.insertDefaults(id, t.w, t.h);
    const occupied = t.list.map((item, i) => occupiedBounds(item, t, i));
    const gap = 6;
    const center = [t.w / 2, t.h / 2];
    for (const scale of [1, .75, .5, .25]) {
      const width = rnd(size.width * scale), height = rnd(size.height * scale);
      if (width < 5 || height < 5) continue;
      const halfW = width / 2, halfH = height / 2;
      const positionsX = [center[0], halfW, t.w - halfW];
      const positionsY = [center[1], halfH, t.h - halfH];
      for (const box of occupied) {
        positionsX.push(box.x0 - gap - halfW, box.x1 + gap + halfW);
        positionsY.push(box.y0 - gap - halfH, box.y1 + gap + halfH);
      }
      let best = null, distance = Infinity;
      for (const x of positionsX) {
        if (x < halfW || x > t.w - halfW) continue;
        for (const y of positionsY) {
          if (y < halfH || y > t.h - halfH) continue;
          const offset = Math.hypot(x - center[0], y - center[1]);
          if (offset >= distance || occupied.some(box =>
            x + halfW > box.x0 - gap && x - halfW < box.x1 + gap &&
            y + halfH > box.y0 - gap && y - halfH < box.y1 + gap)) continue;
          best = [x, y];
          distance = offset;
        }
      }
      if (best) return { id, settings:{ width, height,
        dx:rnd(best[0] - center[0]), dy:rnd(best[1] - center[1]), angle:0, lock:true, mirror:false } };
    }
    throw Error('Vùng đã kín. Hãy thu nhỏ hoặc di chuyển họa tiết để thêm hình.');
  }

  function pick(id) {
    const ts = targets();
    if (ts.some(t => t.list.length + (t.z.layers?.cut ? 1 : 0) >= 24)) {
      throw Error('Mỗi vùng nhận tối đa 24 hình chèn và hình đục.');
    }
    updateLists(ts, t => [...t.list, placeInsert(id, t)], lists => {
      const last = lists[0].length - 1;
      selectionZone = lists.every(list => list.length - 1 === last) ? null : ts[0].z;
      return [last];
    });
  }
  function report(e){const el=by('ins-status');if(el)el.textContent=e.message||String(e);}
  function show(){
    const available = targets();
    if (focus !== available[0].z) {
      indices = [0];
      focus = available[0].z;
      selectionZone = null;
    } else if (selectionZone && !available.some(t => t.z === selectionZone)) {
      selectionZone = null;
      indices = [];
    }
    const ts = available.filter(t => inSelection(t.z));
    const t0 = ts.reduce((a, b) => b.list.length > a.list.length ? b : a);
    indices=indices.filter(i=>t0.list[i]);
    const selectedRows=t=>indices.filter(i=>t.list[i]).map(i=>({t,item:t.list[i],i}));
    const rows=ts.flatMap(selectedRows),first=rows[0],one=rows.length===1;
    const wrap=document.createElement('div');wrap.id='kdv-inserts';details.append(wrap);
    const el=(parent,tag,text,cls)=>{const e=document.createElement(tag);if(cls)e.className=cls;if(text)e.textContent=text;parent.append(e);return e};
    const row=(n,cls='')=>{const r=el(wrap,'div','','ins-row '+cls);r.style.setProperty('--n',n);return r};
    const section=text=>el(wrap,'strong',text,'ins-section');
    const button=(r,text,fn,id)=>{
      const b=el(r,'button',text);b.type='button';if(id)b.id=id;
      b.onclick=e=>{status.textContent='';try{fn(e)}catch(err){report(err)}};
      return b;
    };
    const select=(r,id,choices)=>{
      const s=el(r,'select');s.id=id;for(const [key,name] of choices)s.add(new Option(name,key));return s;
    };
    const picker=row(2,'ins-picker');
    const choice=select(picker,'ins-choice',[...entries.values()].filter(e=>categoryOf(e.id)==='inserts').map(e=>[e.id,e.name]));
    choice.setAttribute('aria-label','Chọn họa tiết');if(first)choice.value=first.item.id;
    button(picker,'＋ Thêm',()=>pick(choice.value),'ins-add');
    const status=el(wrap,'div','','ins-status');status.id='ins-status';status.setAttribute('role','alert');
    if(first){
      const name=by('sample-name'),remove=by('remove-sample');
      name.hidden=remove.hidden=false;
      name.textContent=rows.every(r=>r.item.id===first.item.id)?entries.get(first.item.id)?.name||first.item.id:'Nhiều mẫu';
      name.title=name.textContent;
      remove.onclick=dropChosen;
    }
    if(t0.list.length){
      const list=el(wrap,'div','','ins-list');
      t0.list.forEach((item,i)=>{
        const btn=button(list,(i+1)+'. '+(entries.get(item.id)?.name||item.id),e=>toggle(i,e.shiftKey||e.ctrlKey));
        btn.className='ins-item';
        btn.setAttribute('aria-pressed',String(indices.includes(i)));
      });
      if(t0.list.length>1) el(wrap,'small','Giữ Shift và bấm để chọn nhiều hình.');
    }else el(wrap,'small','Chọn mẫu ở thư viện hoặc bấm ＋ Thêm để chỉnh trong vùng này.');
    const fields={},edges={left:['dx',1],right:['dx',-1],top:['dy',-1],bottom:['dy',1]};
    const asNative=r=>native(r.item,r.t.w,r.t.h,r.i);
    function distances(r){
      const box=S.bounds(asNative(r),window.LofiCNCShapes[r.item.id]);
      return {left:box.x0,right:r.t.w-box.x1,bottom:box.y0,top:r.t.h-box.y1};
    }
    function change(k,v){
      const next=rows.map(r=>{
        const s={...r.item.settings};
        if(edges[k]){const [key,sign]=edges[k];s[key]=rnd(s[key]+sign*(v-distances(r)[k]));}
        else {
          const other=k==='width'?'height':k==='height'?'width':null;
          if(other&&s.lock)s[other]=rnd(s[other]*v/s[k]);
          s[k]=v;
        }
        return s;
      });
      rows.forEach((r,i)=>r.item.settings=next[i]);
      if(['width','height','angle','dx','dy','mirror','rim_adjust'].includes(k))readGap();
      refresh(k);draw();
    }
    function field(parent,k,label,min,max){
      const flag=min===undefined,menu=Array.isArray(min);
      const l=el(parent,'label',flag?'':label,flag?'ins-check':'');
      const f=menu?select(l,'art-'+k,min):el(l,'input');fields[k]=f;f.id='art-'+k;
      if(flag){f.type='checkbox';l.append(label)}
      else if(!menu){f.type='number';f.min=min;f.max=max;f.step='any';f.required=true}
      f.oninput=()=>{
        status.textContent='';
        if(!flag&&!menu&&!f.validity.valid){by('apply').disabled=true;return}
        try {change(k,flag?f.checked:menu?f.value:f.valueAsNumber)}catch(e){report(e)}
      };
      f.onblur=()=>{if(!flag&&!menu&&!f.validity.valid)draw();refresh()};
      return f;
    }
    const center=row(3);
    for(const [text,axis] of [['Tâm X','x'],['Tâm Y','y'],['Căn giữa','xy']])button(center,text,()=>{
      for(const t of ts) for(const a of axis){
        const group=selectedRows(t).map(r=>r.item.settings),key='d'+a;
        const offsets=group.map(s=>s[key]),mid=(Math.min(...offsets)+Math.max(...offsets))/2;
        group.forEach(s=>s[key]=rnd(s[key]-mid));
      }
      refresh();draw();
    });
    section('Cách mép lọt lòng (mm)');
    const margins=row(4);
    for(const [k,label] of Object.entries({left:'Trái',right:'Phải',top:'Trên',bottom:'Dưới'}))
      field(margins,k,label,0,100000).setAttribute('aria-label','Cách mép '+label.toLowerCase());
    const size=row(4);
    field(size,'width','Rộng',5,10000);field(size,'height','Cao',5,10000);
    field(size,'dx','Dịch X',-10000,10000);field(size,'dy','Dịch Y',-10000,10000);
    const flags=row(2);field(flags,'lock','Giữ tỷ lệ');field(flags,'mirror','Lật ngang');
    field(wrap,'mode','Kiểu chèn',[['inlay','Chèn chìm, dọn nền theo viền'],['union','Ghép vào vách'],['background','Đục nền, giữ họa tiết'],['raised','Họa tiết nổi']]);
    const rot=row(3);field(rot,'angle','Xoay (°)',-360,360);field(rot,'depth','Độ nổi',1,100);
    button(rot,'Xoay +90°',()=>{rows.forEach(({item})=>item.settings.angle=(item.settings.angle+450)%360);refresh();draw()});
    const actions=row(2);
    button(actions,'Nhân bản',()=>updateLists(ts,t=>[...t.list,...selectedRows(t).map(({item})=>({id:item.id,settings:{...item.settings,dx:item.settings.dx+20,dy:item.settings.dy+20}}))],
      ()=>selectedRows(t0).map((_,j)=>t0.list.length+j)),'ins-duplicate');
    button(actions,'Xóa hình',dropChosen,'ins-delete');
    section('Khoảng cách nhóm chọn (mm)');
    const tools=row(2),axis=select(tools,'ins-axis',[['y','Dọc'],['x','Ngang']]);axis.setAttribute('aria-label','Hướng');
    const gap=el(tools,'input');gap.type='number';gap.id='ins-spacing';gap.min=0;gap.max=10000;gap.step='any';gap.value=0;
    gap.title='Khoảng cách giữa các hình (mm)';gap.setAttribute('aria-label',gap.title);
    const config=t=>({width:t.w,height:t.h,mode:'frameless',outline:'rectangle',frame:0,items:t.list.map((it,i)=>native(it,t.w,t.h,i))});
    const multi=indices.length>1&&ts.every(t=>indices.every(i=>t.list[i]));
    function readGap(){
      if(!multi)return;
      try{const m=S.current(config(t0),indices,axis.value,window.LofiCNCShapes);gap.value=m.uniform&&m.value>=0?rnd(m.value):0}catch(_){}
    }
    gap.onkeydown=e=>{if(e.key==='Enter'&&multi){e.preventDefault();apply.click()}};
    if(multi)axis.value=S.suggestedAxis(config(t0),indices);
    axis.onchange=readGap;readGap();
    function arrange(dir,centered){
      const plans=ts.map(t=>{
        const c=config(t);
        if(centered){
          indices.forEach((i,j)=>{
            c.items[i].x=dir==='x'?t.w*(j+1)/(indices.length+1):t.w/2;
            c.items[i].y=dir==='y'?t.h*(j+1)/(indices.length+1):t.h/2;
          });
          return c;
        }
        return S.arrange(c,indices,dir,gap.valueAsNumber,window.LofiCNCShapes);
      });
      ts.forEach((t,j)=>indices.forEach(i=>{
        const p=plans[j].items[i];Object.assign(t.list[i].settings,{dx:rnd(p.x-t.w/2),dy:rnd(p.y-t.h/2)});
      }));axis.value=dir;if(centered)readGap();refresh();draw();
    }
    const sort=row(2);
    const vertical=button(sort,'Xếp dọc',()=>arrange('y',true)),horizontal=button(sort,'Xếp ngang',()=>arrange('x',true));
    const apply=button(wrap,'Áp dụng khoảng cách',()=>arrange(axis.value,false));
    for(const f of [axis,gap,vertical,horizontal,apply])f.disabled=!multi;
    if(!multi)el(wrap,'small','Chọn ít nhất 2 hình để xếp và chỉnh khoảng cách.');
    section('Điều chỉnh viền');
    field(wrap,'even_insert','Làm đều vòng và hình lặp');
    field(wrap,'rim_adjust','Bù dày/mỏng viền (±mm)',-30,30);
    const rings=row(2);
    field(rings,'inner_rim_mm','Viền trong (mm)',.1,5000);
    field(rings,'outer_rim_mm','Viền ngoài (mm)',.1,5000);
    const measure=el(wrap,'small');
    const reset=button(wrap,'Về viền gốc',()=>{
      for(const {item} of rows){delete item.settings.inner_rim_mm;delete item.settings.outer_rim_mm;item.settings.rim_adjust=0}
      refresh();draw();
    });
    section('Khe và cầu nối');
    field(wrap,'gap_on','Chỉnh khe cho dao CNC 6 mm');
    field(wrap,'inner_gap_scope','Phạm vi chỉnh',[['rim','Viền hồi văn · chia đều cầu nối'],['all','Khe nhỏ trong toàn mẫu']]);
    const clearance=row(2);
    field(clearance,'inner_gap','Khe sau nới (mm)',6.1,100);
    field(clearance,'inner_gap_bridge','Cầu nối đều (mm)',.1,100);
    const note=el(wrap,'div');note.id='ins-clearance-note';note.setAttribute('role','status');
    el(wrap,'small','Khe tối thiểu 6,1 mm. Chỉ chia đều cầu nối khi chỉnh viền hồi văn.');
    const bridge=window.sketchup?.cnc_action||window.sketchup?.kdv_insert_action;
    if(bridge){
      section('Họa tiết riêng');
      function send(action,payload){const key=window.sketchup.cnc_action?'cnc_action':'kdv_insert_action';window.sketchup[key](JSON.stringify({action,payload}))}
      function exportItem(format){
        const item=asNative(first),name=entries.get(item.id).name;
        const built=P.buildItem({id:item.id,items:[item],plane:'xz',thickness:frame().depth},0,window.LofiCNCShapes);
        built.config.name=name;
        if(format==='dxf')send('panel_item_dxf',{name,content:P.dxf(built)});
        else if(format==='skp')send('panel_item_skp',{name,solids:built.solids,material:built.config.material,smoothing:null});
        else send('panel_item_create',built);
      }
      const exp=row(2);
      button(exp,'Xuất riêng DXF',()=>exportItem('dxf')).disabled=!one;
      if (!window.LofiKdvDesktopHost) button(exp,'Xuất riêng SKP',()=>exportItem('skp')).disabled=!one;
      button(wrap,window.LofiKdvDesktopHost?'Tạo họa tiết riêng':'Tạo riêng 3D',()=>exportItem('create')).disabled=!one;
      if(window.sketchup.cnc_action && !window.LofiKdvDesktopHost){
      button(wrap,'Đặt trực tiếp trên vách SketchUp',()=>{
        const item=asNative(first);
        const preview_loops=P.itemParts({...item,x:0,y:0},window.LofiCNCShapes[item.id]).flatMap(p=>[p.outer,...p.holes]);
        send('panel_place_insert',{item,preview_loops});
      }).disabled=!one;
      button(wrap,'Ẩn vạch thành họa tiết đã dựng',()=>send('insert_wall_cleanup',{}));
      el(wrap,'small','Đặt trực tiếp và ẩn vạch dùng cho vách LOFIHOME đang chọn trong SketchUp.');
      }
    }
    refresh=skip=>{
      if(!wrap.isConnected)return;
      if(skip==='paint')for(const t of ts){const f=frame(),rect=openings(f)[f.zones.indexOf(t.z)];if(rect){t.w=rect[2];t.h=rect[3]}}
      if(skip==='paint' && wrap.querySelector('input:focus:invalid'))by('apply').disabled=true;
      note.textContent=[...new Set(ts.flatMap(t=>previews.get(t.z)?.warnings||[]))].join(' ');
      const full=rows.length>0&&rows.every(r=>value(r.item,'inner_gap_scope')==='all');
      fields.inner_gap_bridge.parentElement.hidden=full;
      fields.inner_gap.parentElement.classList.toggle('ins-scope-wide',full);
      let d=[],rim=null;
      try {d=rows.map(distances)}catch(_){}
      if(one)try{rim=P.rimDimensions(asNative(first),window.LofiCNCShapes[first.item.id])}catch(_){}
      for(const [k,f] of Object.entries(fields)){
        const isRim=k==='inner_rim_mm'||k==='outer_rim_mm';
        f.disabled=!first||(!!edges[k]&&!d.length)||(isRim&&!rim)||
          (k==='depth'&&!rows.every(r=>value(r.item,'mode')==='raised'))||
          (k==='even_insert'&&!rows.every(r=>engine.supportsEvenInsert(r.item.id)))||
          ((k==='gap_on'||k==='even_insert'||k.startsWith('inner_gap'))&&!one)||
          ((k==='inner_gap'||k==='inner_gap_bridge')&&!rows.every(r=>r.item.settings.gap_on&&(k!=='inner_gap_bridge'||value(r.item,'inner_gap_scope')==='rim')));
        if(skip===k || (skip==='paint'&&f.matches(':focus')))continue;
        const vals=new Set(rows.map(({item},i)=>edges[k]?d[i]?.[k]:isRim?rim?.[k.split('_')[0]]:value(item,k)));
        let val=vals.size===1?[...vals][0]:undefined;
        if(f.type==='checkbox'){f.indeterminate=vals.size>1;f.checked=!!val}
        else{f.value=typeof val==='number'?rnd(val):val??'';f.placeholder=vals.size>1?'Khác':''}
      }
      measure.textContent=rim?'Kích thước ngoài thực '+rnd(rim.width)+' × '+rnd(rim.height)+' mm.':'Chọn một mẫu có hai vành tròn để chỉnh riêng từng viền.';
      reset.disabled=!rows.some(({item:{settings:s}})=>s.inner_rim_mm!=null||s.outer_rim_mm!=null||s.rim_adjust);
    };
    if(!first)wrap.querySelectorAll('button,input,select').forEach(e=>{if(e!==choice&&e.id!=='ins-add'&&!e.classList.contains('ins-item'))e.disabled=true});
    refresh();
  }
  return {show,build,rootOf,pick,report,overlay,updateBar,dispose,refresh:()=>refresh('paint'),active:z=>inSelection(z)&&indices.length?all(rootOf(z))[indices[0]]:null};
}
