/* Read 2D modelspace geometry in drawing units, flatten curves in mm, then
   classify material, holes and internal islands using even-odd fill. */
(function (root) {
  'use strict';
  const tolerance = 0.025, limit = 120000, tau = Math.PI * 2;
  const fail = message => { throw Error(message); };
  const distance = (a,b) => Math.hypot(a[0]-b[0],a[1]-b[1]);
  function deviation(p,a,b) {
    const x=b[0]-a[0], y=b[1]-a[1], t=Math.max(0,Math.min(1,((p[0]-a[0])*x+(p[1]-a[1])*y)/(x*x+y*y || 1)));
    return distance(p,[a[0]+t*x,a[1]+t*y]);
  }
  function curve(get,lo,hi,out,depth) {
    const a=get(lo), b=get(hi), m=(lo+hi)/2;
    if (depth<17 && [get((lo+m)/2),get(m),get((m+hi)/2)].some(p=>deviation(p,a,b)>tolerance)) {
      curve(get,lo,m,out,depth+1); curve(get,m,hi,out,depth+1);
    } else { if(out.length>=limit) fail('Đường cong quá phức tạp.'); out.push(b); }
  }
  function spline(points,knots,weights,p,project) {
    const n=points.length;
    if (!Number.isInteger(p)||p<1||p>16||n<=p||knots.length!==n+p+1||knots.some((v,i)=>i&&v<knots[i-1])||
        (weights.length && (weights.length!==n||weights.some(v=>v<=0)))) fail('SPLINE có dữ liệu nút hoặc trọng số không hợp lệ.');
    let out=[];
    for(let k=p;k<n;k++) {
      if(knots[k+1]===knots[k]) continue;
      const at=t=>{
        const d=points.slice(k-p,k+1).map((a,i)=>{const w=weights[i+k-p]||1;return [a[0]*w,a[1]*w,w];});
        for(let r=1;r<=p;r++) for(let j=p;j>=r;j--) {
          const i=k-p+j, span=knots[i+p-r+1]-knots[i], f=span?(t-knots[i])/span:0;
          d[j]=d[j].map((v,h)=>d[j-1][h]*(1-f)+v*f);
        }
        return project([d[p][0]/d[p][2],d[p][1]/d[p][2]]);
      };
      if(!out.length) out.push(at(knots[k]));
      curve(at,knots[k],knots[k+1],out,0);
    }
    return out;
  }
  function join(paths) {
    const rings=[], segments=[], nodes=[], cells=new Map(), cell=.012;
    function node(p) {
      const x=Math.floor(p[0]/cell), y=Math.floor(p[1]/cell);
      for(let dx=-1;dx<=1;dx++) for(let dy=-1;dy<=1;dy++)
        for(const i of (cells.get([x+dx,y+dy].join(','))||[])) if(distance(nodes[i].p,p)<=cell) return i;
      const key=[x,y].join(','), i=nodes.length;
      nodes.push({p,links:[]});if(!cells.has(key))cells.set(key,[]);cells.get(key).push(i);return i;
    }
    for(const path of paths) {
      const a=path.points;
      if(a.length<2) fail('Đường DXF thiếu điểm.');
      if(path.closed || distance(a[0],a[a.length-1])<=cell) {
        if(distance(a[0],a[a.length-1])<=cell)a.pop();
        if(a.length<3) fail('Đường bao suy biến.');
        rings.push(a);continue;
      }
      const start=node(a[0]),end=node(a[a.length-1]),i=segments.length;
      segments.push({a,start,end});nodes[start].links.push(i);nodes[end].links.push(i);
    }
    if(nodes.some(n=>n.links.length!==2))fail('DXF có nét hở hoặc giao nhánh. Hãy khép các đường bao dùng để tạo vách.');
    const done=new Set();
    segments.forEach((seg,i)=>{
      if(done.has(i))return;
      let ring=[],current=seg.start,edge=i;
      do {
        const s=segments[edge],forward=current===s.start, a=forward?s.a:s.a.slice().reverse();
        ring=ring.concat(a.slice(0,-1));done.add(edge);current=forward?s.end:s.start;
        edge=nodes[current].links.find(j=>!done.has(j));
      } while(edge!==undefined);
      if(current!==seg.start || ring.length<3)fail('Đường bao DXF không kín.');
      rings.push(ring);
    });
    return rings;
  }
  function shape(paths,clip) {
    if(!paths.length)fail('File DXF không có đường bao 2D.');
    const rings=join(paths), scale=10000, cc=new clip.Clipper(), tree=new clip.PolyTree();
    const seen=new Set();
    for(const ring of rings){
      const q=ring.map(p=>({X:Math.round(p[0]*scale),Y:Math.round(p[1]*scale)}));
      // Ignore duplicate outlines independent of start vertex and direction.
      const strs=q.map(p=>p.X+','+p.Y), min=strs.reduce((a,b)=>a<b?a:b);
      const j=strs.indexOf(min),seq=strs.slice(j).concat(strs.slice(0,j));
      const back=[seq[0]].concat(seq.slice(1).reverse()),key=[seq.join(' '),back.join(' ')].sort()[0];
      if(!seen.has(key)){seen.add(key);if(!cc.AddPath(q,clip.PolyType.ptSubject,true))fail('Đường bao DXF suy biến.');}
    }
    cc.StrictlySimple=true;
    if(!cc.Execute(clip.ClipType.ctUnion,tree,clip.PolyFillType.pftEvenOdd,clip.PolyFillType.pftEvenOdd))fail('Không phân loại được vùng vật liệu.');
    let parts=[],x0=Infinity,y0=Infinity,x1=-Infinity,y1=-Infinity;
    function walk(n) {
      if(n.Contour().length && !n.IsHole()) {
        const ring=path=>path.map(p=>{x0=Math.min(x0,p.X);x1=Math.max(x1,p.X);y0=Math.min(y0,p.Y);y1=Math.max(y1,p.Y);return [p.X,p.Y];});
        parts.push({outer:ring(n.Contour()),holes:n.Childs().map(h=>ring(h.Contour()))});
      }
      n.Childs().forEach(walk);
    }
    walk(tree);
    if(!parts.length||!(x1>x0&&y1>y0))fail('DXF không tạo được vùng kín có diện tích.');
    let vertices=0;
    parts.forEach(part=>[part.outer,...part.holes].forEach(r=>r.forEach(p=>{vertices++;p[0]=(p[0]-x0)/scale;p[1]=(p[1]-y0)/scale;})));
    if(vertices>35000)fail('Mẫu vượt 35.000 đỉnh sau khi đọc. Hãy tách thành các mẫu nhỏ hơn.');
    return {width:(x1-x0)/scale,height:(y1-y0)/scale,thickness:17.5,full_panel:true,parts};
  }
  function read(text,clip) {
    if(typeof text!=='string' || text.length>32000000)fail('File DXF vượt 32 MB hoặc không phải văn bản.');
    if(text.startsWith('AutoCAD Binary DXF')) fail('Hãy lưu DXF dạng văn bản (ASCII) để nhập mẫu.');
    const lines=text.replace(/^\uFEFF/,'').trimEnd().split(/\r\n|\n|\r/);
    if(lines.length%2)fail('File DXF thiếu cặp mã và giá trị.');
    const groups=[],blocks=new Map(),records=[];
    let section='', block=null,record=null,unit=0;
    for(let i=0;i<lines.length;i+=2) {
      const code=Number(lines[i].trim()),v=lines[i+1].trim();
      if(!Number.isInteger(code))fail('Mã nhóm DXF không hợp lệ.');
      if(code===0 && v==='SECTION'){section=(lines[i+3]||'').trim();i+=2;record=null;continue;}
      if(code===0 && v==='ENDSEC'){section='';record=null;continue;}
      if(section==='HEADER'&&code===9&&v==='$INSUNITS')unit=Number(lines[i+3]);
      if(section!=='ENTITIES'&&section!=='BLOCKS')continue;
      if(code===0) {
        record={type:v,p:[]};
        if(section==='ENTITIES')records.push(record);
        else if(v==='BLOCK'){block={header:record,items:[]};groups.push(block);}
        else if(v==='ENDBLK')block=null;
        else if(block)block.items.push(record);
      } else if(record)record.p.push([code,v]);
    }
    const val=(e,k,def=0)=>{const v=e.p.find(x=>x[0]===k);return v?v[1]:def;};
    const nums=(e,k)=>e.p.filter(x=>x[0]===k).map(x=>num(x[1]));
    function num(v){const n=Number(v);if(!Number.isFinite(n))fail('Tọa độ DXF không hợp lệ.');return n;}
    const pt=(e,k)=>[num(val(e,k)),num(val(e,k+10))];
    groups.forEach(b=>blocks.set(String(val(b.header,2)).toUpperCase(),b));
    const scale=[1,25.4,304.8,1609344,1,10,1000,1000000,.0000254,.0254,914.4,1e-7,1e-6,.001,100,10000,100000,1e12,1.495978707e14,9.46073e18,3.08568e19,1200000/3937,100000/3937,3600000/3937,6336000000/3937][unit];
    if(!scale)fail('Đơn vị bản vẽ DXF chưa được hỗ trợ.');
    const paths=[];let total=0,visits=0,zBase;
    function emit(points,closed){
      total+=points.length;if(total>limit)fail('DXF vượt giới hạn chi tiết.');
      if(points.some(p=>p.length<2 || !p.slice(0,2).every(n=>Number.isFinite(n)&&Math.abs(n)<=1e9)))fail('Tọa độ DXF không hợp lệ hoặc vượt giới hạn.');
      paths.push({points,closed});
    }
    function traces(entities,project,ancestry,projectZ) {
      for(let i=0;i<entities.length;i++) {
        if(++visits>limit)fail('DXF vượt giới hạn chi tiết hoặc lặp block.');
        const e=entities[i], t=e.type;
        if(num(val(e,67))===1 || ['TEXT','MTEXT','DIMENSION','POINT','ATTRIB','ATTDEF','SEQEND','VIEWPORT','LEADER','MLEADER'].includes(t))continue;
        if(Math.abs(num(val(e,210)))+Math.abs(num(val(e,220)))>1e-8||num(val(e,230,1))!==1)fail('Mẫu cần nằm trên mặt phẳng XY với pháp tuyến +Z.');
        if(t==='INSERT'){
          const name=String(val(e,2)).toUpperCase(),b=blocks.get(name);
          if(!b||ancestry.includes(name)||ancestry.length>15)fail('Block DXF không hợp lệ.');
          const o=pt(e,10),base=pt(b.header,10),a=num(val(e,50))*Math.PI/180,c=Math.cos(a),s=Math.sin(a);
          const rows=num(val(e,71,1)),cols=num(val(e,70,1));
          if(!Number.isInteger(rows)||!Number.isInteger(cols)||rows<1||cols<1||rows*cols>10000)fail('Số hàng/cột block không hợp lệ hoặc quá lớn.');
          const oz=num(val(e,30)), bz=num(val(b.header,30)), sz=num(val(e,43,1));
          for(let r=0;r<rows;r++)for(let k=0;k<cols;k++)traces(b.items,p=>{
            const x=(p[0]-base[0])*num(val(e,41,1))+k*num(val(e,44)),y=(p[1]-base[1])*num(val(e,42,1))+r*num(val(e,45));
            return project([o[0]+c*x-s*y,o[1]+s*x+c*y]);
          },ancestry.concat(name),z=>projectZ(oz+(z-bz)*sz));
          continue;
        }
        const zs=t==='LWPOLYLINE'?[num(val(e,38))]:nums(e,30).concat(t==='LINE'?nums(e,31):[]);
        for(const localZ of zs.length?zs:[0]){const z=projectZ(localZ);if(!Number.isFinite(z))fail('Cao độ DXF không hợp lệ.');if(zBase===undefined)zBase=z;if(Math.abs(z-zBase)*scale>.02)fail('DXF chứa hình không đồng phẳng.');}
        if(t==='LINE'){emit([project(pt(e,10)),project(pt(e,11))],false);continue;}
        if(t==='SPLINE'){
          const xs=nums(e,10),ys=nums(e,20);if(xs.length!==ys.length)fail('SPLINE bị thiếu tọa độ.');
          emit(spline(xs.map((x,j)=>[x,ys[j]]),nums(e,40),nums(e,41),num(val(e,71)),project),!!(num(val(e,70))&1));continue;
        }
        if(['CIRCLE','ARC','ELLIPSE'].includes(t)){
          const center=pt(e,10),axis=t==='ELLIPSE'?pt(e,11):[num(val(e,40)),0],ratio=t==='ELLIPSE'?num(val(e,40)):1;
          const start=t==='ARC'?num(val(e,50))*Math.PI/180:t==='ELLIPSE'?num(val(e,41)):0;
          let end=t==='ARC'?num(val(e,51))*Math.PI/180:t==='ELLIPSE'?num(val(e,42,tau)):tau;
          if(end<=start)end+=tau;
          const at=a=>project([center[0]+axis[0]*Math.cos(a)-axis[1]*ratio*Math.sin(a),center[1]+axis[1]*Math.cos(a)+axis[0]*ratio*Math.sin(a)]);
          const out=[at(start)];curve(at,start,end,out,0);emit(out,Math.abs(end-start-tau)<1e-8);continue;
        }
        if(t==='POLYLINE'||t==='LWPOLYLINE'){
          const vs=[],closed=!!(num(val(e,70))&1);
          if(t==='POLYLINE'){
            if(num(val(e,70))&(8|16|64))fail('POLYLINE 3D cần chuyển sang đường bao 2D.');
            while(entities[i+1]&&entities[i+1].type==='VERTEX'){const v=entities[++i];if((num(val(v,70))&(32|64|128)) || Math.abs(num(val(v,30)))*scale>.02)fail('Đỉnh POLYLINE cần chuyển về đường bao 2D.');vs.push([...pt(v,10),num(val(v,42))]);}
          } else for(const [k,v] of e.p){if(k===10)vs.push([num(v),0,0]);else if(vs.length&&k===20)vs[vs.length-1][1]=num(v);else if(vs.length&&k===42)vs[vs.length-1][2]=num(v);}
          if(vs.length<2)fail('POLYLINE thiếu điểm.');
          const out=[project(vs[0])];
          for(let j=0;j<vs.length-(closed?0:1);j++){
            const a=vs[j],b=vs[(j+1)%vs.length],bulge=a[2];
            if(Math.abs(bulge)<1e-12){out.push(project(b));continue;}
            const k=(1-bulge*bulge)/(4*bulge),cx=(a[0]+b[0])/2-(b[1]-a[1])*k,cy=(a[1]+b[1])/2+(b[0]-a[0])*k;
            const r=Math.hypot(a[0]-cx,a[1]-cy),start=Math.atan2(a[1]-cy,a[0]-cx);
            curve(v=>project([cx+r*Math.cos(v),cy+r*Math.sin(v)]),start,start+4*Math.atan(bulge),out,0);
          }
          emit(out,closed);continue;
        }
        fail('Đối tượng '+t+' chưa được hỗ trợ. Hãy chuyển thành đường bao 2D trong CAD.');
      }
    }
    traces(records,p=>[p[0]*scale,p[1]*scale],[],z=>z);
    const result=shape(paths,clip);
    if(result.width>10000 || result.height>10000 || result.parts.length>1024)fail('Kích thước DXF phải tối đa 10.000 mm và không quá 1.024 vùng vật liệu.');
    return result;
  }
  root.LofiExternalDXF={read};
})(typeof window==='undefined'?globalThis:window);
