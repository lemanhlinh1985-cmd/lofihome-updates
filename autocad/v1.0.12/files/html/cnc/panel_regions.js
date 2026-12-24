(function(root){
  'use strict';
  var P=root.LofiCNCPanel,G=root.LofiCNCGeometry,C=root.ClipperLib,S=10000;
  var normalizeOne=P.normalize,buildOne=P.build;
  function clone(v){return JSON.parse(JSON.stringify(v));}
  function paths(loops){return loops.map(function(l){return l.map(function(p){return {X:Math.round(p[0]*S),Y:Math.round(p[1]*S)};});});}
  function loops(p){return p.map(function(l){return l.map(function(v){return [v.X/S,v.Y/S];});});}
  function boolean(a,b,type){
    if(!a.length)return type==='union'?b:[];
    if(!b.length&&type!=='union')return type==='difference'?a:[];
    var clip=new C.Clipper(C.Clipper.ioStrictlySimple),out=[];
    clip.AddPaths(a,C.PolyType.ptSubject,true);if(b.length)clip.AddPaths(b,C.PolyType.ptClip,true);
    if(!clip.Execute(C.ClipType['ct'+type[0].toUpperCase()+type.slice(1)],out,C.PolyFillType.pftNonZero,C.PolyFillType.pftNonZero))throw Error('Không ghép được các vùng.');
    return out;
  }
  function area(p){return Math.abs(p.reduce(function(a,l){return a+C.Clipper.Area(l);},0))/S/S;}
  function winding(l,positive){return (G.area(l)>0)===positive?l:l.slice().reverse();}
  function shape(r){return paths([winding(r.outer,true)].concat(r.holes.map(function(h){return winding(h,false);})));}
  function contains(p,loop){return C.Clipper.PointInPolygon({X:Math.round(p[0]*S),Y:Math.round(p[1]*S)},paths([loop])[0])!==0;}
  function boundedCells(packet){
    var input=packet.segments;
    if(!Array.isArray(input)||input.length>4000)throw Error('Tối đa 4000 đoạn line cho một lần đọc vùng.');
    var segments=[],seen={};
    input.forEach(function(s){
      if(!Array.isArray(s)||s.length!==2||s.some(function(p){return !Array.isArray(p)||p.length!==2||p.some(function(v){return !Number.isFinite(v);});}))throw Error('Line không hợp lệ.');
      var key=s.map(function(p){return p.map(function(v){return Math.round(v*S);}).join(',');}).sort().join('|');
      if(seen[key]||Math.hypot(s[0][0]-s[1][0],s[0][1]-s[1][1])<.0001)return;
      seen[key]=true;segments.push({a:s[0],b:s[1],ts:[0,1]});
    });
    function sub(a,b){return [a[0]-b[0],a[1]-b[1]];}
    function cross(a,b){return a[0]*b[1]-a[1]*b[0];}
    function dot(a,b){return a[0]*b[0]+a[1]*b[1];}
    function add(s,t){if(t>=-1e-8&&t<=1+1e-8)s.ts.push(Math.max(0,Math.min(1,t)));}
    for(var i=0;i<segments.length;i++)for(var j=i+1;j<segments.length;j++){
      var a=segments[i],b=segments[j],u=sub(a.b,a.a),v=sub(b.b,b.a),d=sub(b.a,a.a),den=cross(u,v);
      if(Math.abs(den)>1e-10){var t=cross(d,v)/den,q=cross(d,u)/den;if(t>=-1e-8&&t<=1+1e-8&&q>=-1e-8&&q<=1+1e-8){add(a,t);add(b,q);}}
      else if(Math.abs(cross(d,u))<.00001*Math.hypot(u[0],u[1])){
        add(a,dot(d,u)/dot(u,u));add(a,dot(sub(b.b,a.a),u)/dot(u,u));
        add(b,dot(sub(a.a,b.a),v)/dot(v,v));add(b,dot(sub(a.b,b.a),v)/dot(v,v));
      }
    }
    var nodes=[],indices={},edges=[],edgeKeys={};
    function node(p){var key=p.map(function(v){return Math.round(v*S);}).join(',');if(indices[key]===undefined){indices[key]=nodes.length;nodes.push({p:key.split(',').map(function(v){return Number(v)/S;}),links:[]});}return indices[key];}
    segments.forEach(function(s){
      var ts=s.ts.sort(function(a,b){return a-b;}).filter(function(v,i,a){return !i||v-a[i-1]>1e-9;});
      for(var k=1;k<ts.length;k++){
        var ends=[ts[k-1],ts[k]].map(function(t){return node([s.a[0]+(s.b[0]-s.a[0])*t,s.a[1]+(s.b[1]-s.a[1])*t]);});
        if(ends[0]===ends[1])continue;var key=ends.slice().sort(function(a,b){return a-b;}).join(':');if(edgeKeys[key])continue;
        edgeKeys[key]=true;var id=edges.length;edges.push(ends);ends.forEach(function(n){nodes[n].links.push(id);});
      }
    });
    // A dangling line or bridge has no enclosed area. Keep it out of the face
    // walk, without extending it or changing the user's original drawing.
    var discovery=[],low=[],time=0,bridges={};
    function visit(n,parent){discovery[n]=low[n]=++time;nodes[n].links.forEach(function(e){if(e===parent)return;var pair=edges[e],m=pair[0]===n?pair[1]:pair[0];if(!discovery[m]){visit(m,e);low[n]=Math.min(low[n],low[m]);if(low[m]>discovery[n])bridges[e]=true;}else low[n]=Math.min(low[n],discovery[m]);});}
    nodes.forEach(function(_,n){if(!discovery[n])visit(n,-1);});
    var links=nodes.map(function(node,n){return node.links.filter(function(e){return !bridges[e];}).map(function(e){return edges[e][0]===n?edges[e][1]:edges[e][0];}).sort(function(a,b){return Math.atan2(nodes[a].p[1]-node.p[1],nodes[a].p[0]-node.p[0])-Math.atan2(nodes[b].p[1]-node.p[1],nodes[b].p[0]-node.p[0]);});});
    var walked={},cycles=[];
    links.forEach(function(list,a){list.forEach(function(b){
      if(walked[a+':'+b])return;var u=a,v=b,ring=[],guard=0;
      do{walked[u+':'+v]=true;ring.push(nodes[u].p);var next=links[v],w=next[(next.indexOf(u)+next.length-1)%next.length];u=v;v=w;if(++guard>edges.length*2)throw Error('Không khép được vùng.');}while(u!==a||v!==b);
      if(G.area(ring)>.001)cycles.push(G.validateLoop(ring,'Vùng chia bằng line'));
    });});
    var regions=cycles.map(function(outer,i){
      var children=cycles.filter(function(h,j){return j!==i&&Math.abs(G.area(h))<Math.abs(G.area(outer))&&G.fits(h,outer,.00001);});
      children=children.filter(function(h){return !children.some(function(other){return h!==other&&Math.abs(G.area(other))>Math.abs(G.area(h))&&G.fits(h,other,.00001);});});
      return {outer:winding(outer,true),holes:children.map(function(h){return winding(h,false);})};
    });
    var masks=(packet.faces||[]).map(function(f){return paths(f.map(function(l,i){return winding(l,i===0);}));}).reduce(function(a,b){return boolean(a,b,'union');},[]);
    if(masks.length)regions=regions.filter(function(r){return area(boolean(shape(r),masks,'intersection'))>area(shape(r))-.001;});
    if(!regions.length)throw Error('Chưa có vùng kín. Nối line tới đường biên rồi đọc lại.');
    if(regions.length>64)throw Error('Tối đa 64 vùng; chọn ít vùng hơn.');
    regions.sort(function(a,b){var x=G.bounds(a.outer),y=G.bounds(b.outer);return y.y1-x.y1||x.x0-y.x0;});
    return {regions:regions,ignored_lines:Object.keys(bridges).length};
  }
  function normalize(input){
    input=input||{};
    if(input.custom_regions===undefined)return normalizeOne(input);
    var plain=Object.assign({},input);delete plain.custom_regions;
    var c=normalizeOne(plain),rs=input.custom_regions;
    if(c.show_overall_dimensions!==undefined && typeof c.show_overall_dimensions!=='boolean')throw Error('Lựa chọn ghim kích thước tổng không hợp lệ.');
    if(c.outline!=='custom'||!Array.isArray(rs)||!rs.length||rs.length>64)throw Error('Bản chia vùng không hợp lệ.');
    var basis=input.region_basis;
    if(input.region_panel!==undefined && (input.region_panel!==true || rs.length!==1 || input._region_local!==true))throw Error('Thông số tấm tách vùng không hợp lệ.');
    if(!Array.isArray(basis)||basis.length!==2||basis.some(function(v){return !Number.isFinite(v)||v<(input.region_panel===true?1:50)||v>10000;}))throw Error('Kích thước gốc của vùng không hợp lệ.');
    c.region_basis=basis.slice();var ids={},occupied=[];
    c.custom_regions=rs.map(function(r,i){
      if(!r||typeof r.id!=='string'||ids[r.id])throw Error('Mã vùng bị trùng hoặc không hợp lệ.');ids[r.id]=true;
      var outer=G.validateLoop(r.outer,'Biên vùng '+(i+1)),holes=(r.holes||[]).map(function(h){return G.validateLoop(h,'Lỗ trong vùng');}),box=G.bounds(outer);
      if(box.x0<-.001||box.y0<-.001||box.x1>basis[0]+.001||box.y1>basis[1]+.001)throw Error('Vùng nằm ngoài bản vẽ.');
      var region={id:r.id,outer:outer,holes:holes},current=shape(region);
      if(area(boolean(current,occupied,'intersection'))>.001)throw Error('Các vùng chồng diện tích lên nhau.');occupied=boolean(occupied,current,'union');
      if(!r.config||r.config.custom_regions!==undefined)throw Error('Thông số vùng không hợp lệ.');
      region.config=normalizeOne(localConfig(c,region,r.config));return region;
    });
    if(c.custom_regions.reduce(function(n,r){return n+r.outer.length+r.holes.reduce(function(a,h){return a+h.length;},0);},0)>12000)throw Error('Các vùng quá nhiều điểm.');
    return c;
  }
  function placement(master,x,y){
    var p=master.custom_placement;if(!Array.isArray(p))return undefined;p=p.slice();
    for(var i=0;i<3;i++)p[12+i]+=(p[i]*x+p[4+i]*y)/25.4;return p;
  }
  function localConfig(master,r,settings){
    var box=G.bounds(r.outer),sx=master.width/master.region_basis[0],sy=master.height/master.region_basis[1];
    function shift(l){return l.map(function(p){return [(p[0]-box.x0)*sx,(p[1]-box.y0)*sy];});}
    var c=Object.assign({},settings,{_region_local:true,outline:'custom',custom_outer:shift(r.outer),custom_holes:r.holes.map(shift),
      width:(box.x1-box.x0)*sx,height:(box.y1-box.y0)*sy,thickness:master.thickness,plane:master.plane,material:master.material,
      custom_place:master.custom_place,custom_placement:placement(master,box.x0*sx,box.y0*sy),custom_fill_inner:false,custom_lock:true});
    if(master.clean_extra_edges!==undefined)c.clean_extra_edges=master.clean_extra_edges;
    delete c.custom_regions;delete c.region_basis;delete c.region_panel;delete c.show_overall_dimensions;return c;
  }
  function mapAxis(region,axis,transform){
    function change(loop){return loop.map(function(p){var next=p.slice();next[axis]=transform(p[axis]);return next;});}
    region.outer=change(region.outer);region.holes=region.holes.map(change);
  }
  function translatedSweep(region,axis,distance){
    var strips=[];
    [region.outer].concat(region.holes).forEach(function(loop){
      loop.forEach(function(end,i){
        var start=loop[(i+loop.length-1)%loop.length];
        if(start[1-axis]===end[1-axis])return;
        var fromStart=start.slice(),fromEnd=end.slice();
        fromStart[axis]-=distance;fromEnd[axis]-=distance;
        strips.push(winding([fromStart,fromEnd,end,start],true));
      });
    });
    return paths(strips);
  }
  function resizeRegion(input,index,key,value,settings){
    var labels={width:'Rộng',height:'Cao'};
    if(key!=='width' && key!=='height')throw Error('Chọn thông số rộng hoặc cao của vùng.');
    if(!Number.isFinite(value) || value<1 || value>10000)throw Error(labels[key]+' tấm phải từ 1 đến 10000 mm.');
    if(!input || !Array.isArray(input.custom_regions) || !Number.isInteger(index) || index<0 || index>=input.custom_regions.length)throw Error('Chọn một vùng để chỉnh kích thước.');
    var c=normalize(clone(input)),selected=c.custom_regions[index],axis=key==='width'?0:1;
    var coord=axis===0?'x':'y',cross=axis===0?'y':'x',low=coord+'0',high=coord+'1',crossLow=cross+'0',crossHigh=cross+'1';
    var scale=c[key]/c.region_basis[axis],oldSize=selected.config[key],ratio=value/oldSize;
    if(settings)selected.config=Object.assign({},selected.config,clone(settings));
    if(Math.abs(value-oldSize)<1e-8)return normalize(c);

    // Use physical millimetres on the edited axis, even if the original drawing
    // was already scaled as a whole. Keep the other axis and source origin.
    var panels=c.custom_regions.map(function(region){
      if(scale!==1)mapAxis(region,axis,function(v){return v*scale;});
      var box=G.bounds(region.outer);
      return {region:region,original:box,box:box,moved:false};
    });
    var edited=panels[index],anchor=edited.box[low];
    mapAxis(selected,axis,function(v){return anchor+(v-anchor)*ratio;});
    edited.box=G.bounds(selected.outer);edited.moved=ratio>1;
    selected.config.items.forEach(function(item){item[coord]*=ratio;});

    // Only push an originally forward neighbour. Rechecking in source order
    // propagates the resize across a row or column without resizing its other panels.
    panels.sort(function(a,b){return a.original[low]-b.original[low];});
    panels.forEach(function(panel){
      if(!panel.moved)return;
      var footprint=shape(panel.region),travel=panel.box[low]-panel.original[low],sweep;
      panels.forEach(function(other){
        if(other===panel || panel.box[crossLow]>=other.box[crossHigh] || panel.box[crossHigh]<=other.box[crossLow])return;
        var collision=panel.box[low]<other.box[high] && panel.box[high]>other.box[low] &&
          area(boolean(footprint,shape(other.region),'intersection'))>.001;
        // An irregular panel can push a neighbour beyond the next panel in its
        // lane. Test its swept boundary to keep that neighbour in the same order.
        if(!collision && travel>.001 && panel.box[low]>=other.box[high] && other.original[low]>panel.original[low]){
          if(!sweep)sweep=translatedSweep(panel.region,axis,travel);
          collision=area(boolean(sweep,shape(other.region),'intersection'))>.001;
        }
        if(!collision)return;
        if(panel.original[high]>other.original[low]+.001)throw Error('Biên vùng đang đan nhau. Giảm kích thước hoặc chỉnh lại đường chia vùng.');
        var move=panel.box[high]-other.box[low];
        mapAxis(other.region,axis,function(v){return v+move;});
        other.box=G.bounds(other.region.outer);other.moved=true;
      });
    });

    var extent=Math.max.apply(Math,panels.map(function(panel){return panel.box[high];}));
    var total=c.region_panel===true?extent:Math.max(c[key],extent);
    if(total>10000)throw Error(labels[key]+' tổng sau khi dời các vùng vượt 10000 mm.');
    c.region_basis[axis]=c[key]=total;
    if(c.region_panel===true){
      c=Object.assign({},c,localConfig(c,selected,selected.config),{width:c.width,height:c.height,custom_placement:c.custom_placement});
    }
    return normalize(c);
  }
  function boxEdges(loop,box){
    return loop.length===4 && loop.every(function(p){
      return (p[0]===box.x0 || p[0]===box.x1) && (p[1]===box.y0 || p[1]===box.y1);
    });
  }
  function dragEdgeFrame(master,index,edge){
    if(['left','right','bottom','top'].indexOf(edge)<0)throw Error('Chọn cạnh của tấm để kéo.');
    if(!master || !Array.isArray(master.custom_regions) || !Number.isInteger(index) || !master.custom_regions[index])throw Error('Chọn một vùng để kéo cạnh.');
    var axis=edge==='left' || edge==='right'?0:1,upper=edge==='right' || edge==='top';
    var key=axis===0?'width':'height',coord=axis===0?'x':'y',cross=axis===0?'y':'x';
    var lo=coord+'0',hi=coord+'1',crossLo=cross+'0',crossHi=cross+'1';
    var scale=master[key]/master.region_basis[axis],target=master.custom_regions[index],box=G.bounds(target.outer);
    var current=box[upper?hi:lo]*scale,opposite=box[upper?lo:hi]*scale;
    var limits={min:upper?opposite+1:0,max:upper?master[key]:opposite-1,current:current};
    if(boxEdges(target.outer,box))master.custom_regions.forEach(function(region,i){
      if(i===index)return;
      var other=G.bounds(region.outer);
      if(other[crossLo]>=box[crossHi] || other[crossHi]<=box[crossLo] || !boxEdges(region.outer,other))return;
      if(upper && other[lo]>=box[hi]-.00001)limits.max=Math.min(limits.max,Math.max(current,other[lo]*scale));
      if(!upper && other[hi]<=box[lo]+.00001)limits.min=Math.max(limits.min,Math.min(current,other[hi]*scale));
    });
    return {axis:axis,scale:scale,coord:coord,opposite:opposite,limits:limits};
  }
  function dragLimits(master,index,edge){
    return dragEdgeFrame(master,index,edge).limits;
  }
  function masterFootprint(master){
    var box=G.bounds(master.custom_outer);
    function project(loop){
      return loop.map(function(p){return [(p[0]-box.x0)*master.region_basis[0]/(box.x1-box.x0),(p[1]-box.y0)*master.region_basis[1]/(box.y1-box.y0)];});
    }
    return shape({outer:project(master.custom_outer),holes:master.custom_holes.map(project)});
  }
  function insideMaster(master,region){
    return area(boolean(shape(region),masterFootprint(master),'difference'))<=.001;
  }
  function applyRegionEdge(c,index,drag,next,settings){
    var target=c.custom_regions[index],current=drag.limits.current;
    if(settings)target.config=Object.assign({},target.config,clone(settings));
    if(Math.abs(next-current)<1e-8)return normalize(c);
    var ratio=(next-drag.opposite)/(current-drag.opposite),anchor=drag.opposite/drag.scale;
    mapAxis(target,drag.axis,function(v){return anchor+(v-anchor)*ratio;});
    target.config.items.forEach(function(item){item[drag.coord]*=ratio;});
    if(!insideMaster(c,target))throw Error('Cạnh kéo vượt biên dạng tổng.');
    return normalize(c);
  }
  function resizeRegionEdge(input,index,edge,coordinate,settings){
    if(!Number.isFinite(coordinate))throw Error('Vị trí cạnh không hợp lệ.');
    var c=normalize(clone(input)),drag=dragEdgeFrame(c,index,edge),bounds=drag.limits;
    return applyRegionEdge(c,index,drag,Math.max(bounds.min,Math.min(bounds.max,coordinate)),settings);
  }
  function rectanglePath(x0,y0,x1,y1){
    return paths([[[x0,y0],[x1,y0],[x1,y1],[x0,y1]]]);
  }
  function moveRegionAxis(region,axis,from,to){
    if(Math.abs(to-from)<1e-8)return false;
    mapAxis(region,axis,function(value){return to+(value-from);});
    return true;
  }
  function centerRegionAxis(master,region,axis,obstacles){
    var box=G.bounds(region.outer),extent=master.region_basis[axis];
    var start=axis===0?box.x0:box.y0,end=axis===0?box.x1:box.y1;
    var band=axis===0?rectanglePath(0,box.y0,extent,box.y1):rectanglePath(box.x0,0,box.x1,extent);
    var coord=axis===0?'X':'Y';
    // Project clipped material onto this axis and leave room for the whole panel.
    var spans=boolean(obstacles,band,'intersection').filter(C.Clipper.Orientation).map(function(loop){
      var values=loop.map(function(point){return point[coord]/S;});
      return [Math.min.apply(Math,values),Math.max.apply(Math,values)];
    }).sort(function(a,b){return a[0]-b[0];});
    var cursor=0,best=null,bestDistance=Infinity,size=end-start;
    function considerGap(lower,upper){
      if(upper-lower<size-1/S)return;
      var distance=Math.max(lower-start,end-upper,0);
      if(distance<bestDistance){best=(lower+upper-size)/2;bestDistance=distance;}
    }
    spans.forEach(function(span){
      if(span[0]>cursor)considerGap(cursor,span[0]);
      cursor=Math.max(cursor,span[1]);
    });
    considerGap(cursor,extent);
    if(best===null)throw Error('Không thể căn giữa vì không có khoảng trống vừa tấm.');
    return moveRegionAxis(region,axis,start,best);
  }
  function alignRegion(input,index,selection,settings){
    if(!input || !Array.isArray(input.custom_regions) || !Number.isInteger(index) || !input.custom_regions[index])throw Error('Chọn một vùng để căn mép.');
    var horizontal=selection.horizontal,vertical=selection.vertical,center=selection.center===true;
    if((horizontal && horizontal!=='left' && horizontal!=='right') || (vertical && vertical!=='bottom' && vertical!=='top'))throw Error('Cạnh căn không hợp lệ.');
    if(!horizontal && !vertical && !center)return null;
    var c=normalize(clone(input)),selected=c.custom_regions[index],box=G.bounds(selected.outer),moved=false;
    if(horizontal)moved=horizontal==='left'?moveRegionAxis(selected,0,box.x0,0):moveRegionAxis(selected,0,box.x1,c.region_basis[0]);
    if(vertical)moved=(vertical==='bottom'?moveRegionAxis(selected,1,box.y0,0):moveRegionAxis(selected,1,box.y1,c.region_basis[1])) || moved;
    if(center && (!horizontal || !vertical)){
      var envelope=rectanglePath(0,0,c.region_basis[0],c.region_basis[1]);
      var obstacles=boolean(envelope,masterFootprint(c),'difference');
      c.custom_regions.forEach(function(other,i){if(i!==index)obstacles=obstacles.concat(shape(other));});
      if(!horizontal)moved=centerRegionAxis(c,selected,0,obstacles) || moved;
      if(!vertical)moved=centerRegionAxis(c,selected,1,obstacles) || moved;
    }
    if(!moved)return null;
    if(!insideMaster(c,selected))throw Error('Không thể căn mép vì tấm sẽ vượt biên dạng khung tổng.');
    var footprint=shape(selected);
    var obstruction=c.custom_regions.findIndex(function(other,i){
      return i!==index && area(boolean(footprint,shape(other),'intersection'))>.001;
    });
    if(obstruction>=0)throw Error('Không thể căn mép vì vị trí mới chồng lên Vùng '+(obstruction+1)+'.');
    if(settings)selected.config=Object.assign({},selected.config,clone(settings));
    return normalize(c);
  }
  function alignRegionEdge(input,index,edge,settings){
    if(edge==='left' || edge==='right')return alignRegion(input,index,{horizontal:edge},settings);
    if(edge==='bottom' || edge==='top')return alignRegion(input,index,{vertical:edge},settings);
    throw Error('Cạnh căn không hợp lệ.');
  }
  function regionEditIndices(input,indices){
    if(!input || input.region_panel===true || !Array.isArray(input.custom_regions))throw Error('Chọn bố cục có các vùng để chỉnh.');
    if(!Array.isArray(indices) || !indices.length || indices.some(function(i){
      return !Number.isInteger(i) || i<0 || i>=input.custom_regions.length;
    }))throw Error('Chọn vùng hợp lệ để thực hiện.');
    return new Set(indices);
  }
  function deleteRegions(input,indices){
    var selection=regionEditIndices(input,indices);
    if(selection.size===input.custom_regions.length)throw Error('Giữ ít nhất một vùng trong bố cục.');
    var doc=clone(input);
    doc.custom_regions=doc.custom_regions.filter(function(_,i){return !selection.has(i);});
    return normalize(doc);
  }
  function movePastedItem(item,source,target){
    var left=item.x*target.width/source.width,bottom=item.y*target.height/source.height;
    // A motif that was intentionally cut by the source edge keeps its overhang.
    // Otherwise preserve its size whenever it fits at the corresponding center.
    var angle=item.angle*Math.PI/180,cos=Math.abs(Math.cos(angle)),sin=Math.abs(Math.sin(angle));
    var halfWidth=(item.width*cos+item.height*sin)/2,halfHeight=(item.width*sin+item.height*cos)/2;
    var sourceX=Math.min(item.x,source.width-item.x),sourceY=Math.min(item.y,source.height-item.y);
    var targetX=Math.min(left,target.width-left),targetY=Math.min(bottom,target.height-bottom);
    var scale=Math.min(1,sourceX>=halfWidth-1e-8 ? targetX/halfWidth : 1,
      sourceY>=halfHeight-1e-8 ? targetY/halfHeight : 1);
    scale=Math.max(scale,5/Math.min(item.width,item.height));
    item.x=left;item.y=bottom;
    item.width*=scale;item.height*=scale;
  }
  function borderOpening(settings,models){
    if(!models || !settings.border || !settings.border.enabled ||
       !models[settings.id] || !models[settings.border.id])return null;
    var center=buildOne(Object.assign({},settings,{items:[]}),models,false).inner_frame_info;
    if(!center || !center.rectangular || center.loops.length!==1)return null;
    var box=G.bounds(center.loops[0]),area=(box.x1-box.x0)*(box.y1-box.y0);
    return Math.abs(Math.abs(G.area(center.loops[0]))-area)<=.001 ? box : null;
  }
  function pastedItemBounds(item,model){
    var points=P.itemParts(item,model).reduce(function(rows,part){return rows.concat(part.outer);},[]);
    return points.length ? G.bounds(points) : null;
  }
  function fitsOpening(bounds,opening,gap){
    return bounds.x0>=opening.x0+gap && bounds.y0>=opening.y0+gap &&
      bounds.x1<=opening.x1-gap && bounds.y1<=opening.y1-gap;
  }
  function fitPastedItem(item,model,source,target){
    if(!model || !source || !target)return false;
    var bounds=pastedItemBounds(item,model);
    if(!bounds || !fitsOpening(bounds,source,-.0001))return false;
    var horizontal=(item.x-source.x0)/(source.x1-source.x0),vertical=(item.y-source.y0)/(source.y1-source.y0);
    item.x=target.x0+horizontal*(target.x1-target.x0);
    item.y=target.y0+vertical*(target.y1-target.y0);
    var gap=1;
    for(var attempt=0;attempt<4;attempt++){
      bounds=pastedItemBounds(item,model);
      if(bounds && fitsOpening(bounds,target,gap-.0001))return true;
      if(!bounds)break;
      // Keep machining allowances in real millimetres and recheck the
      // modelled shape after each proportional adjustment.
      var sides=[[item.x-bounds.x0,item.x-target.x0-gap],[bounds.x1-item.x,target.x1-item.x-gap],
        [item.y-bounds.y0,item.y-target.y0-gap],[bounds.y1-item.y,target.y1-item.y-gap]];
      var scale=sides.reduce(function(r,pair){return pair[0]>0 ? Math.min(r,pair[1]/pair[0]) : r;},1);
      if(!(scale>0 && scale<1) || Math.min(item.width,item.height)*scale<5)break;
      item.width*=scale;item.height*=scale;
    }
    throw Error('Họa tiết không vừa lòng viền vùng đích. Hãy chọn vùng lớn hơn hoặc chỉnh lại mẫu nguồn.');
  }
  function pasteRegionSettings(input,sourceSettings,indices,models){
    var selection=regionEditIndices(input,indices),doc=normalize(clone(input));
    if(!sourceSettings || !Number.isFinite(sourceSettings.width) || sourceSettings.width<=0 ||
       !Number.isFinite(sourceSettings.height) || sourceSettings.height<=0)throw Error('Vùng đã sao chép không hợp lệ.');
    var source=normalizeOne(clone(sourceSettings));
    var sourceOpening=source.items.length ? borderOpening(source,models) : null;
    selection.forEach(function(index){
      var region=doc.custom_regions[index],target=region.config;
      var settings=clone(source);
      settings.name=target.name;
      settings.custom_source=target.custom_source;
      settings=localConfig(doc,region,settings);
      var targetOpening=sourceOpening ? borderOpening(settings,models) : null;
      settings.items.forEach(function(item){
        if(!fitPastedItem(item,models && models[item.id],sourceOpening,targetOpening))movePastedItem(item,source,target);
      });
      region.config=settings;
    });
    return normalize(doc);
  }
  function fromCapture(packet,seed){
    var captured=boundedCells(packet),bounds=G.bounds(captured.regions.reduce(function(a,r){return a.concat(r.outer);},[])),w=bounds.x1-bounds.x0,h=bounds.y1-bounds.y0;
    var capturedPlacement=placement({custom_placement:packet.placement},bounds.x0,bounds.y0);
    captured.regions.forEach(function(r){function shift(l){return l.map(function(p){return [p[0]-bounds.x0,p[1]-bounds.y0];});}r.outer=shift(r.outer);r.holes=r.holes.map(shift);});
    var doc=Object.assign({},seed,{outline:'custom',width:w,height:h,thickness:packet.thickness||seed.thickness,
      custom_outer:[[0,0],[w,0],[w,h],[0,h]],custom_holes:[],custom_fill_inner:false,custom_placement:capturedPlacement,
      custom_place:!!packet.placement,custom_source:packet.source,region_basis:[w,h],custom_regions:[],items:[],mode:'solid'});
    delete doc._region_local;delete doc.region_panel;delete doc.border;delete doc.custom_frame_adjust;delete doc.custom_frame_sides;
    doc.custom_regions=captured.regions.map(function(r,i){var box=G.bounds(r.outer),limit=Math.min(box.x1-box.x0,box.y1-box.y0)/4;var settings=Object.assign({},seed,{name:'Vùng '+(i+1),mode:'solid',items:[],frame_equal:true,frame:Math.min(seed.frame,limit),margin:Math.min(seed.margin,limit),equal_margins:true});delete settings.border;delete settings.custom_frame_adjust;delete settings.custom_frame_sides;delete settings.custom_regions;delete settings.region_basis;delete settings.region_panel;return Object.assign(r,{id:'region-'+(i+1),config:settings});});
    return {config:normalize(doc),ignored_lines:captured.ignored_lines};
  }
  function assets(c){
    var list=c.custom_regions?c.custom_regions.map(function(r){return r.config;}):[c];
    return Array.from(new Set(list.reduce(function(a,s){return a.concat([s.id],/^patterns__dxf_/.test(s.id) && s.dxf_pattern_id?[s.dxf_pattern_id]:[],s.border&&s.border.enabled?[s.border.id]:[],s.items.map(function(i){return i.id;}));},[])));
  }
  function build(input,models,meshRequired){
    input=input||{};
    if(input.custom_regions===undefined)return buildOne(input,models,meshRequired);
    var c=normalize(input),layers={},regionResults=[],warnings=[],sx=c.width/c.region_basis[0],sy=c.height/c.region_basis[1];
    var wallIndex=meshRequired===false ? null : P.insertWallIndex();
    c.custom_regions.forEach(function(r){
      var box=G.bounds(r.outer),dx=box.x0*sx,dy=box.y0*sy;
      var built=buildOne(r.config,models,false,wallIndex && function(paths,z){wallIndex.record(paths,z,dx,dy);});
      regionResults.push({id:r.id,result:built,x:dx,y:dy});
      (built.clearance_warnings || []).forEach(function(message){warnings.push((r.config.name || r.id)+' · '+message);});
      built.contours.forEach(function(s){
        var key=JSON.stringify(s.detached_insert ? [s.z,s.depth,r.id,s.item_uid,s.item_id] : [s.z,s.depth]);
        var metadata=s.detached_insert ? {detached_insert:true,item_uid:s.item_uid,item_id:s.item_id,item_region_id:r.id} : {};
        var layer=layers[key]||(layers[key]={z:s.z,depth:s.depth,paths:[],metadata:metadata});
        var moved=s.loops.map(function(l){return l.map(function(p){return [p[0]+dx,p[1]+dy];});});
        // Every operation is bounded by the chosen region, including union,
        // background and raised motifs that previously could cross its edge.
        var boundary=shape({outer:r.outer.map(function(p){return [p[0]*sx,p[1]*sy];}),holes:r.holes.map(function(l){return l.map(function(p){return [p[0]*sx,p[1]*sy];});})});
        layer.paths=boolean(layer.paths,boolean(paths(moved),boundary,'intersection'),'union');
      });
    });
    var selective=c.custom_regions.some(function(r){return r.config.items.some(function(i){return !!i.inner_gap;});});
    var hasRing=c.custom_regions.some(function(r){return r.config.items.some(function(i){return i.even_insert || i.inner_gap_scope==='rim' || i.inner_rim_mm!==undefined || i.outer_rim_mm!==undefined;});});
    var solids=[],contours=[],points=0,holes=0,volume=0,removedVertices=0;
    Object.keys(layers).forEach(function(key){var layer=layers[key];
      var profile=P.cleanParts(P.parts(layer.paths),c.clean_extra_edges);
      removedVertices+=profile.removed;
      profile.parts.forEach(function(p){contours.push(Object.assign({loops:[p.outer].concat(p.holes),z:layer.z,depth:layer.depth},layer.metadata));holes+=p.holes.length;});
      P.cleanParts(P.solidParts(layer.paths),c.clean_extra_edges).parts.forEach(function(p){
      var ls=[p.outer].concat(p.holes),n=ls.reduce(function(a,l){return a+l.length;},0),a=Math.abs(G.area(p.outer))-p.holes.reduce(function(a,h){return a+Math.abs(G.area(h));},0);
      if(a<.0001)return;points+=n;
      if(points>35000||solids.length>=1024)throw Error('Toàn bộ bản vẽ quá nhiều chi tiết. Tăng cỡ hoa văn hoặc giảm số vùng.');
      var mesh=meshRequired===false?null:G.triangulate(p.outer,p.holes);
      if(mesh){mesh.triangulate_sides=true;if(selective)mesh.alternate_short_sides=true;if(hasRing)mesh.contour_prism=true;}
      if(wallIndex && !layer.metadata.detached_insert)wallIndex.mark(mesh,layer.z);
      solids.push(Object.assign({loops:ls,mesh:mesh,z:layer.z,depth:layer.depth,area:a},layer.metadata));volume+=a*layer.depth;
    });});
    if(!solids.length)throw Error('Các vùng không còn vật liệu.');
    var result={config:c,width:c.width,height:c.height,thickness:c.thickness,solids:solids,contours:contours,holes:holes,points:points,volume:volume,tiles:0,
      base_count:solids.filter(function(s){return s.z===0;}).length,region_count:solids.length,warnings:warnings,region_results:regionResults};
    if(c.clean_extra_edges===true)result.cleanup_removed_vertices=removedVertices;
    return result;
  }
  // Native creation keeps one independently editable root Group per region.
  // Build each panel through the same regional clipping path, including motifs
  // crossing an edge. A one-region document retains that clipping on later edits.
  function separatePanels(input,models){
    var c=normalize(input);
    if(!c.custom_regions || c.region_panel===true)return null;
    return c.custom_regions.map(function(r){
      var local=clone(r.config),single=clone(local);
      single.region_panel=true;single.region_basis=[local.width,local.height];
      single.custom_regions=[{id:r.id,outer:clone(local.custom_outer),holes:clone(local.custom_holes),config:local}];
      var built=build(single,models,true);delete built.region_results;
      built.region_id=r.id;return built;
    });
  }
  P.normalize=normalize;P.build=build;
  root.LofiPanelRegions={capture:fromCapture,cells:boundedCells,localConfig:localConfig,resizeRegion:resizeRegion,dragLimits:dragLimits,resizeRegionEdge:resizeRegionEdge,alignRegionEdge:alignRegionEdge,alignRegion:alignRegion,deleteRegions:deleteRegions,pasteRegionSettings:pasteRegionSettings,assets:assets,build:build,clone:clone,separatePanels:separatePanels};
})(typeof window==='undefined'?globalThis:window);

/* LOFIHOME_EXTERNAL_DXF_INTEGRATED_1_9_2 */
