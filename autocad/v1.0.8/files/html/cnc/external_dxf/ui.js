(function () {
  'use strict';
  if(document.getElementById('lofiExternalDXFButton') || !window.LofiExternalDXFHost || typeof LofiExternalDXFHost.call!=='function')return;
  const library=window.LofiOriginalCNC, panel=window.LofiPanelUI, catalog=window.LofiOriginalCNCCatalog;
  const pending=new Map(),button=document.createElement('button'),picker=document.createElement('input');
  button.type='button';button.id='lofiExternalDXFButton';button.textContent='Chọn mẫu ngoài (.dxf)';
  button.style.cssText='width:100%;margin:0 0 8px;background:#087d68;color:white;font-weight:600';
  picker.type='file';picker.accept='.dxf';picker.hidden=true;
  const search=document.getElementById('originalSearch');search.before(button,picker);
  const report=(message,error)=>window.lofiCNCReply({type:error?'error':'status',message});
  // Keep a single saved parameter for the library editor and the DXF shortcut.
  const bar=document.querySelector('.panel-editor [data-panel="bar_adjust"]');
  const dimensions=document.querySelector('.panel-editor [data-panel="width"]');
  const material=document.querySelector('.panel-editor [data-panel="material"]');
  const materialLabel=material&&material.closest('label');
  const materialOriginallyHidden=materialLabel&&materialLabel.hidden;
  const editor=dimensions.closest('.panel-editor');
  const sizeGrid=dimensions.closest('.fields');
  const nameLabel=editor.querySelector('[data-panel="name"]').closest('label');
  const thicknessLabel=editor.querySelector('[data-panel="thickness"]').closest('label');
  sizeGrid.prepend(nameLabel,thicknessLabel);
  const height=document.querySelector('.panel-editor [data-panel="height"]');
  const sizeSection=dimensions.closest('details');
  const sizeButton=document.querySelector('[aria-controls="'+sizeSection.id+'"]');
  const featureBody=document.getElementById('panelFeatureBody');
  const ratioLabel=document.createElement('label');
  ratioLabel.id='lofiDXFRatio';ratioLabel.className='check';ratioLabel.hidden=true;
  const ratioLock=document.createElement('input');
  ratioLock.type='checkbox';ratioLock.id='lofiDXFRatioLock';
  ratioLabel.append(ratioLock,' Khóa tỉ lệ mẫu DXF');
  ratioLabel.title='Bật để giữ tỉ lệ gốc. Khi bật lại, chiều rộng hiện tại quyết định chiều cao.';
  ratioLock.addEventListener('change',()=>panel.setExternalRatioLock(ratioLock.checked));
  const layoutBox=document.createElement('div');
  layoutBox.id='lofiDXFLayout';layoutBox.hidden=true;
  const layoutInputs={};
  const stockFrame=document.querySelector('.panel-editor [data-panel="frame"]');
  const equalFrame=document.querySelector('.panel-editor [data-panel="frame_equal"]');
  let writingStockFrame=false;
  function syncStockFrame(value){
    if(!equalFrame.checked || stockFrame.disabled || (value!==null && !(Number.isFinite(value) && value>0)))return;
    // The host welds its own rectangular frame onto the imported stock.
    // Keep that frame inside the requested rim, including while thinning it.
    stockFrame.value=value===null?0:Math.min(value,Number(stockFrame.max));
    writingStockFrame=true;
    try{stockFrame.dispatchEvent(new Event('input',{bubbles:true}));}finally{writingStockFrame=false;}
  }
  stockFrame.addEventListener('input',()=>{
    if(writingStockFrame || layoutBox.hidden || layoutInputs.dxf_rim_mm.parentElement.hidden || !equalFrame.checked)return;
    if(stockFrame.value!=='' && stockFrame.checkValidity())panel.setExternalLayout('dxf_rim_mm',stockFrame.valueAsNumber||null);
  });
  for(const [key,title] of [['dxf_rim_mm','Viền ngoài (mm)'],['dxf_text_gap_mm','Nới khe chữ – vòng (mm)'],['dxf_circle_mm','Đường kính vòng (mm)'],['dxf_ring_width_mm','Bề rộng viền 3 vòng (mm)'],['dxf_ring_gap_mm','Khoảng cách giữa các vòng (mm)']]){
    const label=document.createElement('label'),caption=document.createElement('span'),input=document.createElement('input');
    caption.textContent=title;input.type='number';input.min='0';input.step='any';input.id='lofi_'+key;
    input.addEventListener('input',()=>{
      const value=input.value===''&&!input.validity.badInput?null:input.valueAsNumber;
      if(key==='dxf_rim_mm')syncStockFrame(value);
      panel.setExternalLayout(key,value);
    });
    label.append(caption,input);layoutBox.append(label);layoutInputs[key]=input;
  }
  const band=layoutInputs.dxf_ring_width_mm;
  band.title='Bề rộng từ mép ngoài đến mép trong mỗi vòng. Áp dụng cho cả ba vòng.';
  const bandLabel=band.parentElement,bandRow=document.createElement('div');
  bandLabel.htmlFor=band.id;
  const bandGroup=document.createElement('div');
  bandGroup.className='lofi-ring-width';bandLabel.replaceWith(bandGroup);
  bandGroup.append(bandLabel,bandRow);
  for(const step of [-1,1]){
    const b=document.createElement('button');b.type='button';b.textContent=step<0?'−':'+';
    b.setAttribute('aria-label',step<0?'Giảm viền vòng 1 mm':'Tăng viền vòng 1 mm');
    b.addEventListener('click',()=>{
      const width=Number(band.value || band.placeholder)+step;
      if(width<=0)return;
      band.value=String(Number(width.toFixed(4)));
      band.dispatchEvent(new Event('input',{bubbles:true}));
    });
    bandRow.append(b);
    if(step===-1)bandRow.append(band);
  }
  layoutInputs.dxf_circle_mm.title='Đường kính ngoài theo chiều ngang, áp dụng chung cho các vòng nhận diện được.';
  const ringRow=document.createElement('div');
  ringRow.className='lofi-ring-row';
  layoutBox.append(ringRow);
  ringRow.append(layoutInputs.dxf_circle_mm.parentElement,bandGroup,layoutInputs.dxf_ring_gap_mm.parentElement);
  layoutInputs.dxf_ring_gap_mm.title='Khoảng cách ngang từ mép ngoài vòng này đến mép ngoài vòng kế bên. Để trống để về bố cục gốc.';
  layoutInputs.dxf_text_gap_mm.title='Số mm nới thêm so với chữ gốc. Thu chữ về tâm và kéo dài các cầu nối đang có.';
  const roles=document.createElement('div');
  roles.id='lofiDXFRoles';roles.hidden=true;
  roles.setAttribute('role','group');roles.setAttribute('aria-label','Chọn phần vách từ thư viện');
  const choices=[['geometry','Hoa văn'],['borders','Viền'],['inserts','Chèn'],['cutouts','Đục']];
  let target=null,owner=null;
  function cancelPick(){
    target=owner=null;
    roles.querySelectorAll('input').forEach(input=>{input.checked=false;});
    document.querySelectorAll('#originalCards .lofi-role-picked').forEach(card=>card.classList.remove('lofi-role-picked'));
  }
  function markPick(id){
    for(const card of document.querySelectorAll('#originalCards .original-card')){
      card.classList.toggle('lofi-role-picked',!!id && card.dataset.id===id);
    }
  }
  for(const [group,caption] of choices){
    const label=document.createElement('label'),input=document.createElement('input');
    input.type='checkbox';input.value=group;
    input.addEventListener('change',()=>{
      const on=input.checked;cancelPick();
      if(!on)return;
      const cfg=panel.getConfig();
      const filter=document.querySelector('#originalFilters [data-category="'+group+'"]');
      if(!filter)return;
      search.value='';filter.click();
      target=group;owner=cfg.id;input.checked=true;
      if(group==='geometry')markPick(cfg.dxf_pattern_id);
      if(group==='inserts'){
        const section=document.getElementById('insertList').closest('details');
        if(!section.open)document.querySelector('[aria-controls="'+section.id+'"]').click();
        const current=cfg.items.find(item=>item.uid==='dxf-cluster-'+cfg.id);
        if(current)markPick(current.id);
      }
      const first=document.querySelector('#originalCards .original-card');
      if(first)first.scrollIntoView({block:'nearest'});
    });
    label.append(input,caption);roles.append(label);
  }
  document.getElementById('insertAdd').addEventListener('click',event=>{
    if(target!=='inserts' || roles.hidden || panel.getConfig().id!==owner)return;
    event.preventDefault();event.stopImmediatePropagation();
    const id=document.getElementById('insertChoice').value;
    if(panel.pickExternalPart('inserts',id))markPick(id);
  },true);
  document.getElementById('originalFilters').addEventListener('click',event=>{
    const filter=event.target.closest('[data-category]');
    if(filter && filter.dataset.category!==target)cancelPick();
  });
  document.getElementById('originalCards').addEventListener('click',event=>{
    const card=event.target.closest('.original-card');
    if(!card || !target || roles.hidden || card.closest('.arranging'))return;
    if(panel.getConfig().id!==owner || document.getElementById('originalGroup').value!==target){cancelPick();return;}
    const entry=catalog.find(item=>item.id===card.dataset.id);
    if(!entry)return;
    event.preventDefault();event.stopImmediatePropagation();
    if(entry.external_dxf && entry.id!==owner){
      report('Chọn hoa văn trong kho Hình học. Bỏ tích Hoa văn để đổi mẫu DXF.');return;
    }
    if(panel.pickExternalPart(target,entry.id))markPick(entry.id);
  },true);
  const strip=document.createElement('div');
  strip.id='lofiDXFStroke';strip.hidden=true;
  strip.innerHTML='<label for="lofiDXFStrokeValue">Bù nét hoa văn (mm)</label> <button type="button" data-dxf-step="-1">− Mỏng</button> <input id="lofiDXFStrokeValue" type="number" aria-label="Bù nét hoa văn (mm)"> <button type="button" data-dxf-step="1">+ Dày</button> <button type="button" data-dxf-reset>Nét gốc</button>';
  const style=document.createElement('style');
  style.textContent=`
    #originalLibrary:not(.special-frame-active) .original-heading{
      flex-flow:row nowrap;align-items:center;justify-content:flex-start;gap:6px;
      min-width:0;max-width:100%;overflow-x:auto;overflow-y:hidden;
    }
    #originalLibrary .original-heading>#lofiPreviewToolbar,
    #originalLibrary .original-heading>.panel-mode,
    #originalLibrary #lofiHeadingActions,
    #originalLibrary #lofiPreviewToolbar :is(.preview-tools,.panel-zoom){
      flex:0 0 auto;flex-wrap:nowrap;align-items:center;max-width:none;white-space:nowrap;
    }
    #originalLibrary .original-heading>.panel-mode{margin-inline-start:auto;width:auto}
    #originalLibrary #lofiPreviewToolbar:not([hidden]){flex-wrap:nowrap;align-items:center}
    #originalLibrary .panel-design>#lofiPreviewToolbar{overflow-x:auto;overflow-y:hidden}
    #originalLibrary #lofiPreviewToolbar label:not([hidden]){
      display:inline-flex;flex-flow:row nowrap;align-items:center;gap:4px;
      margin:0;white-space:nowrap;
    }
    #originalLibrary #lofiPreviewToolbar label input[type=checkbox]{flex:none;width:auto;margin:0}
    #originalLibrary #lofiPreviewToolbar #sourcePanelPreset{margin:0!important}
    #originalLibrary .original-heading button{flex:none;white-space:nowrap}
    @media (max-width:1380px){
      #originalLibrary .original-heading,
      #originalLibrary .original-heading :is(#lofiPreviewToolbar,.preview-tools,.panel-zoom,.panel-mode,#lofiHeadingActions){gap:3px}
      #originalLibrary .original-heading :is(#lofiPreviewToolbar,.panel-mode,#lofiHeadingActions) button{
        font-size:11px;line-height:1.2;padding:4px;min-height:25px;
      }
      #originalLibrary #lofiPreviewToolbar .preview-tools strong{max-width:132px;min-width:0}
      #originalLibrary #lofiPreviewToolbar .preview-tools label{font-size:11px}
      #originalLibrary #panelZoomValue{min-width:32px}
    }
    @media (max-width:1240px){
      #originalLibrary .original-heading #lofiPreviewToolbar #sourcePanelPreset{font-size:0}
      #originalLibrary .original-heading #sourcePanelPreset::after{content:"Nạp vách mẫu";font-size:11px}
      #originalLibrary .original-heading #lofiPreviewToolbar .preview-tools strong{max-width:102px}
    }
    #lofiDXFStroke:not([hidden]){display:grid;grid-template-columns:auto minmax(44px,1fr) auto;align-items:center;gap:5px;margin:8px 0}
    #lofiDXFStroke label{grid-column:1/3;grid-row:1;margin:0;font-weight:600}
    #lofiDXFStroke [data-dxf-reset]{grid-column:3;grid-row:1}
    #lofiDXFStroke input{width:100%;min-width:0;margin:0;box-sizing:border-box;text-align:center}
    #lofiDXFStroke button{min-width:0;white-space:nowrap;padding:5px}
    #lofiDXFRatio[hidden]{display:none}
    #panelPreview.lofi-free-dxf .panel-sheet-drawing path[vector-effect="non-scaling-stroke"][fill-rule="evenodd"]{stroke:none}
    #lofiDXFRatio:not([hidden]){display:flex;align-items:center;gap:6px;margin:7px 0}
    #lofiDXFRatio input{width:auto;margin:0}
    #lofiDXFLayout:not([hidden]){display:grid;grid-template-columns:1fr 1fr;gap:6px 8px;margin:9px 0 12px}
    #lofiDXFLayout label{display:flex;flex-direction:column;min-width:0;margin:0}
    #lofiDXFLayout label[hidden]{display:none}
    #lofiDXFLayout input{width:100%;min-width:0;box-sizing:border-box}
    #lofiDXFLayout button{align-self:end;padding:5px}
    #lofiDXFLayout .lofi-ring-width[hidden]{display:none}
    #lofiDXFLayout .lofi-ring-row:not([hidden]){grid-column:1/-1;display:grid;grid-template-columns:minmax(0,1fr) minmax(0,1.15fr) minmax(0,1fr);align-items:end;gap:5px}
    #lofiDXFLayout .lofi-ring-row input{height:30px;padding-inline:4px}
    #lofiDXFLayout .lofi-ring-row>div{min-width:0}
    #lofiDXFLayout .lofi-ring-width>div{display:grid;grid-template-columns:auto minmax(0,1fr) auto;gap:3px;align-items:center}
    #lofiDXFLayout .lofi-ring-width button{min-width:0;align-self:stretch;padding:2px 4px}
    #lofiDXFRoles:not([hidden]){display:grid;flex:0 0 auto;grid-template-columns:repeat(4,minmax(0,1fr));gap:3px;margin:0 0 8px}
    #lofiDXFRoles label{display:flex;flex-direction:column;align-items:center;gap:3px;margin:0;cursor:pointer;white-space:nowrap}
    #lofiDXFRoles input{width:auto;margin:0;flex:none}
    #originalCards .lofi-role-picked{outline:2px solid #087d68;outline-offset:-2px}
    .lofi-dxf-dimensions .lofi-dxf-backing-label,.lofi-dxf-dimensions #panelPatternReset{display:none}
  `;
  document.head.appendChild(style);
  const presetButton=document.getElementById('sourcePanelPreset');
  if(presetButton){
    const originalTip=presetButton.title;
    const showPresetSize=()=>{
      const text=presetButton.textContent.trim();
      if(text){presetButton.title=[text,originalTip].filter(Boolean).join(' · ');presetButton.setAttribute('aria-label',text);}
    };
    showPresetSize();
    new MutationObserver(showPresetSize).observe(presetButton,{childList:true,subtree:true,characterData:true});
  }
  dimensions.closest('.fields').after(ratioLabel,layoutBox,strip);
  editor.querySelector('.panel-mode-row').after(roles);
  bar.closest('label').classList.add('lofi-dxf-backing-label');
  const stroke=strip.querySelector('input'),reset=strip.querySelector('[data-dxf-reset]');
  for(const key of ['min','max','step'])stroke[key]=bar[key];
  const mode=document.getElementById('panelMode');
  function refreshStroke(){
    const picked=panel.getRegionSelection();
    let cfg=panel.getConfig();
    const regionEditor=!!cfg.custom_regions;
    if(regionEditor){const region=cfg.custom_regions[panel.getRegionIndex()];cfg=region && region.config;}
    strip.hidden=!mode.classList.contains('active') || picked.length>1 || !cfg || !/^patterns__dxf_/.test(cfg.id);
    if(materialLabel)materialLabel.hidden=materialOriginallyHidden || !strip.hidden;
    ratioLabel.hidden=strip.hidden || regionEditor || cfg.outline==='custom';
    document.getElementById('panelPreview').classList.toggle('lofi-free-dxf',!ratioLabel.hidden && cfg.dxf_lock_ratio===false);
    if(!ratioLabel.hidden)ratioLock.checked=cfg.dxf_lock_ratio!==false;
    const shape=!strip.hidden && cfg.mode==='pattern' && cfg.full_panel!==false && cfg.outline==='rectangle' && window.LofiCNCShapes && LofiCNCShapes[cfg.id];
    const info=shape && LofiDXFLayout.nativeValues(cfg,shape);
    const showRings=info && info.count && !LofiDXFLayout.replacesCluster(cfg);
    ringRow.hidden=!showRings;
    roles.hidden=!shape || regionEditor;
    if(target && (roles.hidden || cfg.id!==owner))cancelPick();
    roles.querySelector('[value="geometry"]').disabled=!info || info.frame==null;
    layoutBox.hidden=!info || (info.frame==null && !info.count);
    if(!layoutBox.hidden){
      for(const [key,native] of [['dxf_rim_mm',info.frame],['dxf_circle_mm',showRings?info.circle:null],['dxf_text_gap_mm',showRings?0:null],['dxf_ring_gap_mm',showRings?info.ringGap:null]]){
        const input=layoutInputs[key],value=key==='dxf_rim_mm'?LofiDXFLayout.frameWidth(cfg,shape):cfg[key];
        input.parentElement.hidden=native==null;
        input.placeholder=native==null?'':String(Number(native.toFixed(2)));
        if((value==null && input.value!=='') || (value!=null && input.valueAsNumber!==value))input.value=value==null?'':value;
      }
      bandGroup.hidden=!showRings || info.ringWidth==null;
      if(!bandGroup.hidden){
        const saved=cfg.dxf_ring_width_mm;
        const value=saved==='native'?Number(info.ringWidth.toFixed(2)):(saved==null?LofiDXFLayout.defaultRingWidth:saved);
        band.placeholder=String(value);
        if(document.activeElement!==band || band.value!==''){
          if(band.valueAsNumber!==value)band.value=value;
        }
      }
      layoutInputs.dxf_circle_mm.previousElementSibling.textContent='Đường kính '+(info.count>1?info.count+' ':'')+'vòng (mm)';
    }
    sizeSection.classList.toggle('lofi-dxf-dimensions',!strip.hidden);
    if(strip.hidden)return;
    if(stroke.value!==bar.value)stroke.value=bar.value;
    stroke.disabled=bar.disabled;
    for(const b of strip.querySelectorAll('[data-dxf-step]')){
      const atLimit=Number(b.dataset.dxfStep)>0 ? stroke.valueAsNumber>=Number(bar.max) : stroke.valueAsNumber<=Number(bar.min);
      b.disabled=bar.disabled || atLimit;
    }
    reset.disabled=bar.disabled || (stroke.value!=='' && stroke.valueAsNumber===0);
  }
  function applyStroke(){
    bar.value=stroke.value;bar.dispatchEvent(new Event('input',{bubbles:true}));refreshStroke();
  }
  stroke.addEventListener('input',applyStroke);
  strip.addEventListener('click',e=>{
    const b=e.target.closest('button');if(!b||b.disabled)return;
    if(b===reset)stroke.value='0';
    else if(Number(b.dataset.dxfStep)>0)stroke.stepUp();
    else stroke.stepDown();
    applyStroke();
  });
  let refreshPending=false,showDimensions=false;
  function syncLater(){
    if(refreshPending)return;
    refreshPending=true;
    requestAnimationFrame(()=>{
      refreshPending=false;refreshStroke();
      if(showDimensions && !strip.hidden){
        if(!sizeSection.open)sizeButton.click();
        featureBody.scrollTop=0;
      }
      showDimensions=false;
    });
  }
  window.addEventListener('lofi-source-select',event=>{
    if(!event.detail.loaded && event.detail.item.external_dxf)showDimensions=true;
    syncLater();
  });
  window.addEventListener('lofi-cnc-reply',event=>{
    if(event.detail.type==='panel_config'){cancelPick();showDimensions=true;}
    syncLater();
  });
  mode.addEventListener('click',()=>{showDimensions=true;syncLater();});
  for(const el of [bar,document.getElementById('panelPatternGap')])el.addEventListener('input',syncLater);
  document.getElementById('panelPatternReset').addEventListener('click',syncLater);
  const observer=new MutationObserver(syncLater);
  observer.observe(mode,{attributes:true,attributeFilter:['class']});
  observer.observe(bar,{attributes:true,attributeFilter:['disabled']});
  observer.observe(document.getElementById('panelTitle'),{childList:true,subtree:true,characterData:true});
  refreshStroke();
  function call(action,payload) {
    if(!window.LofiExternalDXFHost)throw Error('Bộ nhận DXF chưa sẵn sàng. Mở lại bảng LOFIHOME.');
    LofiExternalDXFHost.call(action,payload||{});
  }
  function register(raw,shape) {
    let e=catalog.find(x=>x.id===raw.id);
    if(!e){
      e=Object.assign({},raw,{external_dxf:true,full_panel:true});
      const w=e.width,h=e.height;
      if(w>=50&&w<=10000&&h>=50&&h<=10000)e.panel_preset=Object.assign({},LofiCNCPanel.defaults,{
        id:e.id,name:e.name,width:w,height:h,thickness:e.thickness,frame:0,margin:0,left:0,right:0,top:0,bottom:0,
        frame_left:0,frame_right:0,frame_top:0,frame_bottom:0,full_panel:true,follow_frame:true,dxf_lock_ratio:true,items:[],mode:'pattern'
      });
      if(e.panel_preset)e.reset_to_panel_preset=true;
      catalog.unshift(e);panel.registerExternal(e);
    }
    if(shape){window.LofiCNCShapes=window.LofiCNCShapes||{};window.LofiCNCShapes[e.id]=shape;}
    return e;
  }
  function load(id) {
    if(!pending.has(id)){
      let resolve,reject;
      const promise=new Promise((ok,err)=>{resolve=ok;reject=err;});
      pending.set(id,{promise,resolve,reject});
      try{call('load',{id});}catch(error){pending.delete(id);reject(error);return promise;}
    }
    return pending.get(id).promise;
  }
  // Derive from the imported DXF every time, including after free resizing.
  // Updating the partner in the same native input event keeps preview and
  // create/update on the same dimensions, without recursive input events.
  function resize(cfg,key,entry){
    if((key!=='width' && key!=='height') || cfg.outline==='custom' ||
       !/^patterns__dxf_/.test(cfg.id))return;
    const source=(entry && entry.external_dxf && entry) || (cfg.external_dxf && cfg.external_dxf.shape);
    if(!source || !(source.width>0 && source.height>0) || !(cfg[key]>0))return;
    if(cfg.dxf_lock_ratio===false){
      // Older saved drafts recorded W and H but no reference scale. Use
      // their existing horizontal dimensions when reopening them.
      if(!(cfg.dxf_free_scale>0) && cfg.width>0)cfg.dxf_free_scale=cfg.width/source.width;
      return;
    }
    const other=key==='width'?'height':'width';
    const factor=source[other]/source[key];
    const target=cfg[key]*factor;
    if(!Number.isFinite(target))return;
    if(Math.abs(cfg[other]-target)>0.0005*Math.max(1,factor) || !(cfg[other]>0)){
      cfg[other]=Number(target.toFixed(3));
    }
    (other==='height'?height:dimensions).value=cfg[other];
  }
  let importCleared=false;
  window.addEventListener('lofi-panel-preview-cleared',()=>{
    cancelPick();
    if(button.disabled)importCleared=true;
    for(const id of ['sourcePanelPreset','sourceFitPattern','sourceKeepFullPanel','catalogMotifSize']){
      const control=document.getElementById(id);
      if(control)(control.closest('label') || control).hidden=true;
    }
    refreshStroke();
  });
  window.LofiDXFUI={load,resize,register,receive(packet){
    if(packet.error){
      if(pending.has(packet.id)){pending.get(packet.id).reject(Error(packet.error));pending.delete(packet.id);}
      button.disabled=false;report(packet.error,true);return;
    }
    if(packet.items){packet.items.forEach(e=>register(e));library.refreshExternal();return;}
    const e=register(packet.item,packet.shape);
    if(pending.has(e.id)){pending.get(e.id).resolve(packet.shape);pending.delete(e.id);}
    if(packet.selected){
      button.disabled=false;
      if(importCleared){library.refreshExternal();return;}
      const old=panel.getConfig(), virgin=!panel.getRegionSelection().length && !old.custom_regions && !old.custom_outer &&
        old.id===LofiCNCPanel.defaults.id && old.width===LofiCNCPanel.defaults.width && old.height===LofiCNCPanel.defaults.height &&
        !old.items.length && old.mode==='pattern';
      if(document.getElementById('originalLibrary').classList.contains('special-frame-active')){
        document.getElementById('designerTab').click();
        library.show(true);
      }
      if(!mode.classList.contains('active'))mode.click();
      library.focus(e.id);library.choose(e);
      if(virgin && e.panel_preset)window.lofiCNCReply({type:'panel_config',config:e.panel_preset});
      report('Đã nhập '+e.name+' · '+e.width+' × '+e.height+' mm · '+packet.shape.parts.reduce((n,p)=>n+p.holes.length,0)+' lỗ.');
    }
  }};
  const clear=document.createElement('button');clear.id='lofiClearDXFPreview';clear.type='button';clear.textContent='Xóa xem trước';
  clear.title='Làm trống hình xem trước; giữ nguyên đối tượng trong bản vẽ';
  clear.onclick=()=>{cancelPick();panel.clearPreview();};button.after(clear);
  button.onclick=()=>{cancelPick();picker.click();};
  picker.onchange=async()=>{
    const f=picker.files[0];picker.value='';if(!f)return;
    try{
      button.disabled=true;
      importCleared=false;
      if(f.size>32000000)throw Error('File DXF vượt 32 MB.');
      if(!/\.dxf$/i.test(f.name))throw Error('Chọn file có đuôi .dxf.');
      report('Đang đọc '+f.name+'…');
      const shape=LofiExternalDXF.read(await f.text(),ClipperLib);
      call('save',{name:f.name.replace(/\.dxf$/i,''),shape});
    }catch(error){button.disabled=false;report(error.message,true);}
  };
  window.dispatchEvent(new Event('lofi-external-dxf-ready'));
  try{call('list');}catch(error){report(error.message,true);}
})();
