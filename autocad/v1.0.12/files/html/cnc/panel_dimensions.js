(function(root){
  'use strict';
  function number(value){return String(Math.round(value*100)/100);}
  function size(width,height){return number(width)+' × '+number(height)+' mm';}
  function rows(config){
    if(!config.custom_regions)return [{index:0,width:config.width,height:config.height}];
    var sx=config.width/config.region_basis[0],sy=config.height/config.region_basis[1];
    return config.custom_regions.map(function(region,index){
      var box=root.LofiCNCGeometry.bounds(region.outer);
      return {index:index,width:(box.x1-box.x0)*sx,height:(box.y1-box.y0)*sy};
    });
  }
  function pinAnchor(region){
    var width=region.width,height=region.height;
    var rings=[region.config.custom_outer].concat(region.config.custom_holes || []);
    var best=[width/2,height/2],bestScore=0;
    // Sample interior spans so a concave outline or a hole does not hide the anchor.
    [0.5,0.25,0.75].forEach(function(ratio){
      var y=height*ratio,crossings=[];
      rings.forEach(function(ring){
        ring.forEach(function(p,i){
          var q=ring[(i+1)%ring.length];
          if((p[1]>y)!==(q[1]>y))crossings.push(p[0]+(q[0]-p[0])*(y-p[1])/(q[1]-p[1]));
        });
      });
      crossings.sort(function(a,b){return a-b;});
      for(var i=1;i<crossings.length;i+=2){
        var score=(crossings[i]-crossings[i-1])*(ratio===0.5?1.15:1);
        if(score>bestScore){best=[(crossings[i]+crossings[i-1])/2,y];bestScore=score;}
      }
    });
    return best;
  }
  function drawPinned(built,indices,project){
    return indices.map(function(index){
      var entry=(built.region_results || [])[index];
      if(!entry)return '';
      var region=entry.result,anchor=pinAnchor(region);
      var point=project(entry.x+anchor[0],entry.y+anchor[1],region.thickness);
      var label=size(region.width,region.height),width=Math.max(58,label.length*6.6+12);
      var id=String(entry.id).replace(/&/g,'&amp;').replace(/"/g,'&quot;').replace(/</g,'&lt;').replace(/>/g,'&gt;');
      return '<g data-panel-pinned-dimension="'+id+'" transform="translate('+point.join(' ')+')" pointer-events="none" aria-hidden="true">'+
        '<g data-panel-size-screen><rect class="panel-pinned-dimension-bg" x="'+(-width/2)+'" y="-9" width="'+width+'" height="18" rx="4"/>'+
        '<text class="panel-pinned-dimension-label" text-anchor="middle" dominant-baseline="central" font-size="11" font-weight="600">'+label+'</text></g></g>';
    }).join('');
  }
  function drawOverall(built,project){
    var w=built.width,h=built.height,z=built.thickness;
    var offset=Math.max(30,Math.max(w,h)*.075);
    function mark(axis,start,end,a,b,value){
      var text=number(value)+' mm',labelWidth=text.length*7+14;
      var middle=[(a[0]+b[0])/2,(a[1]+b[1])/2];
      var right=axis==='height',labelX=right ? 6 : -labelWidth/2;
      var path='M '+start.join(' ')+' L '+a.join(' ')+' L '+b.join(' ')+' L '+end.join(' ');
      var ticks=[a,b].map(function(point){
        return '<g transform="translate('+point.join(' ')+')"><path class="panel-overall-dimension-line" data-panel-size-screen d="M -4 4 L 4 -4"/></g>';
      }).join('');
      return '<g data-panel-overall-dimension="'+axis+'" data-dimension-label-width="'+labelWidth+'" aria-hidden="true">'+
        '<path class="panel-overall-dimension-line" d="'+path+'"/>'+ticks+
        '<g transform="translate('+middle.join(' ')+')"><g data-panel-size-screen>'+
        '<rect class="panel-pinned-dimension-bg" x="'+labelX+'" y="-9" width="'+labelWidth+'" height="18" rx="4"/>'+
        '<text class="panel-pinned-dimension-label" x="'+(labelX+labelWidth/2)+'" text-anchor="middle" dominant-baseline="central">'+text+'</text>'+
        '</g></g></g>';
    }
    var topLeft=project(0,h,z),topRight=project(w,h,z),bottomRight=project(w,0,z);
    return mark('width',topLeft,topRight,project(0,h+offset,z),project(w,h+offset,z),w)+
      mark('height',topRight,bottomRight,project(w+offset,h,z),project(w+offset,0,z),h);
  }
  function create(hooks){
    var element=document.createElement('section');element.id='panelDimensionInfo';
    element.innerHTML='<strong>Kích thước từng tấm · ngang × cao</strong><div id="panelDimensionList"></div><small id="panelDimensionNote">Biên cong/gấp khúc: kích thước bao ngoài.</small><div id="panelStockReference"><svg viewBox="0 0 1200 4000" role="img" aria-label="Tấm phôi ngang 1200 mm, cao 4000 mm"><rect x="10" y="10" width="1180" height="3980" fill="#eee0ce" stroke="#a97343" stroke-width="20"/></svg><div><strong>Tấm phôi tham chiếu</strong><div id="panelStockSize">1200 mm × 4000 mm</div><small>Ngang × cao</small></div></div>';
    var stock=element.querySelector('#panelStockReference');stock.remove();
    var list=element.querySelector('#panelDimensionList');
    list.addEventListener('click',function(event){var button=event.target.closest('[data-dimension-region]');if(button)hooks.choose(Number(button.dataset.dimensionRegion),event.shiftKey);});
    list.addEventListener('keydown',function(event){var button=event.target.closest('[data-dimension-region]');if(button&&(event.key==='Enter'||event.key===' ')){event.preventDefault();hooks.choose(Number(button.dataset.dimensionRegion),event.shiftKey);}});
    function update(config,selection){
      var scroll=list.scrollTop;
      list.innerHTML='';rows(config).forEach(function(row){
        var item=document.createElement(config.custom_regions?'button':'span');
        item.className='panel-dimension-row';item.dataset.dimensionIndex=row.index;
        item.dataset.width=row.width;item.dataset.height=row.height;
        item.textContent='Tấm '+(row.index+1)+': '+size(row.width,row.height);
        item.title='Ngang '+number(row.width)+' mm · Cao '+number(row.height)+' mm';
        if(config.custom_regions){item.dataset.dimensionRegion=row.index;item.setAttribute('aria-pressed',String(selection.indexOf(row.index)>=0));}
        list.appendChild(item);
      });
      list.scrollTop=scroll;
      element.querySelector('#panelDimensionNote').hidden=config.outline==='rectangle';
    }
    return {element:element,stockElement:stock,update:update};
  }
  root.LofiPanelDimensions={number:number,size:size,rows:rows,drawPinned:drawPinned,drawOverall:drawOverall,create:create};
})(typeof window==='undefined'?globalThis:window);
