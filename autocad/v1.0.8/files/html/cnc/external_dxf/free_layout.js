/* Independent sheet dimensions, with the DXF artwork measured in millimetres. */
(function(root){
  'use strict';
  const R=root.LofiDXFRim, tileCache=new WeakMap(), unit=100000;
  const scale=c=>Number.isFinite(c.dxf_free_scale)&&c.dxf_free_scale>0?c.dxf_free_scale:1;
  const disk=(x,y,r,n)=>Array.from({length:n},(_,i)=>{
    const a=2*Math.PI*i/n;return [x+r*Math.cos(a),y+r*Math.sin(a)];
  });
  const move=(ring,x,y)=>ring.map(p=>({X:p.X+x,Y:p.Y+y}));
  function winding(path,positive){
    return root.ClipperLib.Clipper.Orientation(path)===positive?path:path.slice().reverse();
  }
  function parts(subject,mask){
    const C=root.ClipperLib, engine=new C.Clipper(),tree=new C.PolyTree(),result=[];
    engine.StrictlySimple=true;
    engine.AddPaths(subject,C.PolyType.ptSubject,true);
    engine.AddPaths(mask,C.PolyType.ptClip,true);
    if(!engine.Execute(C.ClipType.ctIntersection,tree,C.PolyFillType.pftNonZero,C.PolyFillType.pftNonZero))
      throw Error('Không dựng được biên vách ở kích thước đã nhập.');
    const xy=r=>r.map(p=>[p.X/R.scale,p.Y/R.scale]);
    for(let p=tree.GetFirst();p;p=p.GetNext())if(!p.IsHole())
      result.push({outer:xy(p.Contour()),holes:p.Childs().map(h=>xy(h.Contour()))});
    return result;
  }
  // Only regularize a stitched repeat when the donor edges establish two
  // perpendicular straight directions. Never fit the medallions or lettering.
  function latticeAngle(f){
    const b=f.aperture,edges=[];
    let x=0,y=0,total=0;
    for(const ring of f.stock.holes)for(let i=0;i<ring.length;i++){
      const a=ring[i],z=ring[(i+1)%ring.length],dx=z[0]-a[0],dy=z[1]-a[1],length=Math.hypot(dx,dy);
      if(!length || [0,1].some(j=>Math.abs(a[j]-z[j])<.001 &&
          (j?[b.y0,b.y1]:[b.x0,b.x1]).some(edge=>Math.abs(a[j]-edge)<.01)))continue;
      if(f.circles.some(r=>[a,z,[(a[0]+z[0])/2,(a[1]+z[1])/2]].some(p=>Math.hypot(p[0]-r.x,p[1]-r.y)<r.outer*1.02)))continue;
      const angle=Math.atan2(dy,dx);
      edges.push([angle,length]);x+=length*Math.cos(4*angle);y+=length*Math.sin(4*angle);total+=length;
    }
    const angle=Math.atan2(y,x)/4;
    const aligned=edges.filter(([a])=>Math.abs(Math.sin(2*(a-angle)))<.035).reduce((s,e)=>s+e[1],0);
    if(!total || aligned<.975*total)return null;
    return angle;
  }
  function stitchStraight(block){
    const C=root.ClipperLib,delta=.003*unit;
    const offset=(paths,by)=>{
      const engine=new C.ClipperOffset(),out=[];
      engine.AddPaths(paths,C.JoinType.jtMiter,C.EndType.etClosedPolygon);engine.Execute(out,by);return out;
    };
    // Donors can be a fraction of a millimetre out of phase. Weld the
    // resulting hairline seams before extracting the complete interior cells.
    return offset(offset(block,delta),-delta);
  }
  function fitStraight(path,angle,u,v){
    const cs=Math.cos(angle),sn=Math.sin(angle),det=u[0]*v[1]-u[1]*v[0];
    const tol=.004*Math.min(Math.hypot(...u),Math.hypot(...v));
    const pts=path.map(p=>{
      const x=(u[0]*p.X+v[0]*p.Y)/unit,y=(u[1]*p.X+v[1]*p.Y)/unit;
      return [x*cs+y*sn,-x*sn+y*cs];
    });
    const lines=[];
    for(let i=0;i<pts.length;i++){
      const a=pts[i],b=pts[(i+1)%pts.length],dx=b[0]-a[0],dy=b[1]-a[1],length=Math.hypot(dx,dy);
      if(length<tol)continue;
      const axis=Math.abs(dx)>=Math.abs(dy)?1:0;
      if(Math.abs(b[axis]-a[axis])>tol)return path;
      const line={axis,dir:Math.sign(b[1-axis]-a[1-axis]),sum:length*(a[axis]+b[axis])/2,weight:length};
      const prev=lines[lines.length-1];
      if(prev && prev.axis===axis && prev.dir===line.dir){prev.sum+=line.sum;prev.weight+=length;}
      else lines.push(line);
    }
    const first=lines[0],last=lines[lines.length-1];
    if(lines.length<4)return path;
    if(first.axis===last.axis && first.dir===last.dir){first.sum+=last.sum;first.weight+=last.weight;lines.pop();}
    if(lines.some((l,i)=>l.axis===lines[(i+1)%lines.length].axis))return path;
    const corners=lines.map((l,i)=>{
      const prev=lines[(i+lines.length-1)%lines.length],p=[];
      p[l.axis]=l.sum/l.weight;p[prev.axis]=prev.sum/prev.weight;return p;
    });
    // Keep any real detail that falls outside the measured seam tolerance.
    if(!pts.every(p=>corners.some((a,i)=>{
      const b=corners[(i+1)%corners.length];
      return Math.hypot(...p.map((n,j)=>n-Math.max(Math.min(a[j],b[j]),Math.min(Math.max(a[j],b[j]),n))))<=tol;
    })))return path;
    return corners.map(([a,b])=>{
      const x=a*cs-b*sn,y=a*sn+b*cs;
      return {X:Math.round(unit*(x*v[1]-y*v[0])/det),Y:Math.round(unit*(y*u[0]-x*u[1])/det)};
    });
  }
  // Recover one complete lattice cell from clean regions of the actual DXF.
  // Integer coordinates in its oblique basis make translated cells share seams.
  function lattice(f){
    if(tileCache.has(f.stock))return tileCache.get(f.stock);
    const [u,v]=R.periods(f.stock,f.aperture,f.circles);
    let tile=null;
    if(u && v){
      const b=f.aperture,d=u[0]*v[1]-u[1]*v[0];
      const originY=(b.y0+b.y1-v[1])/2;
      const uv=([x,y])=>[(v[1]*x-v[0]*(y-originY))/d,(u[0]*(y-originY)-u[1]*x)/d];
      const encode=r=>r.map(p=>{const [a,b]=uv(p);return {X:Math.round(a*unit),Y:Math.round(b*unit)};});
      const aperture=encode(R.rect(b.x0+.003,b.y0+.003,b.x1-.003,b.y1-.003));
      const avoid=f.circles.map(c=>encode(disk(c.x,c.y,c.outer*1.012,80)));
      const usable=R.clip([aperture],avoid,'ctDifference');
      const source=f.stock.holes.map(encode),cell=R.paths([R.rect(0,0,1,1)]);
      let blank=cell,filled=[];
      const xs=aperture.map(p=>p.X/unit),ys=aperture.map(p=>p.Y/unit);
      // Prefer strips which span a full repeat without crossing a medallion.
      // This also avoids stitching a letter or a ring arc into the background.
      const strips=[];
      for(let i=Math.floor(Math.min(...xs));i<Math.ceil(Math.max(...xs));i++){
        const y=[i*u[1],(i+1)*u[1],i*u[1]+v[1],(i+1)*u[1]+v[1]].map(a=>originY+a);
        if(Math.min(...y)<=b.y0 || Math.max(...y)>=b.y1)continue;
        let segments=[[Math.max(0,(b.x0+.05-Math.min(0,v[0]))/u[0]-i),
          Math.min(1,(b.x1-.05-Math.max(0,v[0]))/u[0]-i)]];
        for(const c of f.circles){
          const x=uv([c.x,c.y])[0]-i,r=(c.outer+.4)*Math.hypot(v[1],v[0])/Math.abs(d);
          segments=segments.flatMap(([a,b])=>[[a,Math.min(b,x-r)],[Math.max(a,x+r),b]])
            .filter(([a,b])=>a<b);
        }
        for(const [a,b] of segments)if(b>a)strips.push({i,a,b});
      }
      let edge=0;
      while(edge<1){
        const next=strips.filter(s=>s.a<=edge+1e-9 && s.b>edge+1e-8).sort((a,b)=>b.b-a.b)[0];
        if(!next)break;
        const patch=R.paths([R.rect(edge,0,next.b,1)]);
        filled.push(...R.clip(source.map(p=>move(p,-next.i*unit,0)),patch,'ctIntersection'));
        edge=next.b;
      }
      if(edge>=1)blank=[];else filled=[];
      for(let j=Math.floor(Math.min(...ys));blank.length&&j<Math.ceil(Math.max(...ys));j++){
        for(let i=Math.floor(Math.min(...xs));blank.length&&i<Math.ceil(Math.max(...xs));i++){
          const dx=-i*unit,dy=-j*unit;
          const patch=R.clip(blank,usable.map(p=>move(p,dx,dy)),'ctIntersection');
          if(!patch.length)continue;
          filled.push(...R.clip(source.map(p=>move(p,dx,dy)),patch,'ctIntersection'));
          blank=R.clip(blank,patch,'ctDifference');
        }
      }
      if(!blank.length){
        const paths=R.clip(filled,[],'ctUnion');
        const block=[];
        for(let j=-1;j<=1;j++)for(let i=-1;i<=1;i++)for(const p of paths)block.push(move(p,i*unit,j*unit));
        const angle=latticeAngle(f),merged=R.clip(block,[],'ctUnion');
        const joined=root.ClipperLib.Clipper.CleanPolygons(angle==null?merged:stitchStraight(merged),95);
        const complete=[];
        let periodic=true;
        for(const p of joined){
          if(p.length<3)continue;
          const xx=p.map(q=>q.X),yy=p.map(q=>q.Y),a=Math.min(...xx),b=Math.max(...xx),c=Math.min(...yy),e=Math.max(...yy);
          if((a+b)/2<0 || (a+b)/2>=unit || (c+e)/2<0 || (c+e)/2>=unit)continue;
          if(a<=-unit+2 || b>=2*unit-2 || c<=-unit+2 || e>=2*unit-2 || !root.ClipperLib.Clipper.Orientation(p)){periodic=false;break;}
          complete.push(angle==null?p:fitStraight(p,angle,u,v));
        }
        tile={uv,u,v,originY,paths,complete:periodic && complete.length?complete:null};
      }
    }
    tileCache.set(f.stock,tile);
    return tile;
  }
  function repeats(tile,box,k,dx,dy){
    const corners=box.map(([x,y])=>tile.uv([(x-dx)/k,(y-dy)/k]));
    const xx=corners.map(p=>p[0]),yy=corners.map(p=>p[1]);
    const i0=Math.floor(Math.min(...xx)),i1=Math.ceil(Math.max(...xx));
    const j0=Math.floor(Math.min(...yy)),j1=Math.ceil(Math.max(...yy));
    const copies=(i1-i0)*(j1-j0),vertices=tile.paths.reduce((n,p)=>n+p.length,0);
    if(copies*vertices>450000)throw Error('Khổ tấm này tạo quá nhiều nét hoa văn. Giảm kích thước tấm hoặc tăng cỡ mẫu trước khi bỏ khóa.');
    const all=[],pad=tile.complete?1:0;
    for(let j=j0-pad;j<j1+pad;j++)for(let i=i0-pad;i<i1+pad;i++)
      for(const path of tile.complete||tile.paths)all.push(move(path,i*unit,j*unit));
    const clean=tile.complete?all:root.ClipperLib.Clipper.CleanPolygons(R.clip(all,[],'ctUnion'),95);
    const rings=clean.filter(p=>p.length>=3).map(path=>path.map(p=>{
      const a=p.X/unit,b=p.Y/unit;
      return [dx+(a*tile.u[0]+b*tile.v[0])*k,dy+(tile.originY+a*tile.u[1]+b*tile.v[1])*k];
    }));
    if(!tile.complete)return R.clip(R.paths(rings),R.paths([box]),'ctIntersection');
    const inside=[],border=[];
    const [[x0,y0],,[x1,y1]]=box;
    for(const ring of rings){
      if(ring.every(([x,y])=>x>=x0&&x<=x1&&y>=y0&&y<=y1))inside.push(ring);
      else if(![p=>p[0]<x0,p=>p[0]>x1,p=>p[1]<y0,p=>p[1]>y1].some(side=>ring.every(side)))border.push(ring);
    }
    return R.paths(inside).concat(R.clip(R.paths(border),R.paths([box]),'ctIntersection'));
  }
  function catalogOpenings(c,pattern,box){
    const [[x,y],,[right,top]]=box;
    const P=root.LofiCNCPanel;
    const cfg={id:pattern.id,outline:'rectangle',width:c.width,height:c.height,thickness:c.thickness,
      frame:0,margin:0,left:0,right:0,top:0,bottom:0,items:[],module:c.module,
      full_panel:pattern.full_panel===true};
    const pitch=typeof P.libraryPatternModule==='function'?P.libraryPatternModule(cfg):null;
    if(pitch!=null)cfg.module=Math.max(cfg.module||0,pitch);
    const full=pattern.full_panel===true;
    const contours=full?pattern.parts.map(p=>({loops:[p.outer,...p.holes]})):P.build(cfg,{[pattern.id]:pattern},false).contours;
    let u0=0,v0=0,u1=pattern.width,v1=pattern.height;
    if(pattern.full_panel===true){
      // A library sheet can carry its own rectangular frame. Fit its openings
      // to the existing DXF frame so that selecting it cannot add another rim.
      const panel=contours.find(p=>p.loops.length>1 && R.rect(0,0,u1,v1)
        .every(q=>p.loops[0].some(a=>Math.hypot(a[0]-q[0],a[1]-q[1])<.001)));
      if(panel){
        u0=v0=Infinity;u1=v1=-Infinity;
        for(const ring of panel.loops.slice(1))for(const [u,v] of ring){
          u0=Math.min(u0,u);u1=Math.max(u1,u);v0=Math.min(v0,v);v1=Math.max(v1,v);
        }
      }
    }
    const solids=[];
    for(const part of contours){
      for(const [i,ring] of part.loops.entries()){
        const loop=pattern.full_panel===true?ring.map(([u,v])=>[x+(u-u0)*(right-x)/(u1-u0),y+(v-v0)*(top-y)/(v1-v0)]):ring;
        solids.push(winding(R.paths([loop])[0],i===0));
      }
    }
    return R.clip(R.paths([box]),solids,'ctDifference');
  }
  function build(c,data,f,frame,pattern){
    const replace=f.stock && f.circles.length===3 && root.LofiDXFLayout.replacesCluster(c);
    const k=c.dxf_lock_ratio===false?scale(c):c.width/data.width,dx=(c.width-data.width*k)/2,dy=(c.height-data.height*k)/2;
    const gap=replace?null:c.dxf_ring_gap_mm;
    if(gap!=null && (!Number.isFinite(gap) || gap<0 || !f.stock || f.circles.length<2))
      throw Error('Nhập khoảng cách không âm cho mẫu có ít nhất hai vòng.');
    const locked={...c,items:[],dxf_pattern_id:null,dxf_ring_gap_mm:null,dxf_lock_ratio:true,width:data.width*k,height:data.height*k};
    if(gap==null && !replace && !pattern && Math.abs(dx)<.001 && Math.abs(dy)<.001)return root.LofiDXFLayout.layoutOnly(locked,data);
    const stock=R.paths([R.rect(0,0,c.width,c.height)]),stroke=c.bar_adjust||0;
    const decorate=(s)=>root.LofiDXFLayout.layoutOnly({...locked,frame:0,dxf_rim_mm:null,dxf_circle_mm:null,
      width:data.width*s,height:data.height*s},data);
    const result=shapes=>({...data,width:c.width,height:c.height,parts:shapes,dxf_ring_adjusted:true});
    if(!f.stock){
      const original=decorate(k),solid=[];
      for(const p of original.parts)for(const [i,r] of [p.outer,...p.holes].entries())
        solid.push(winding(R.paths([r.map(([x,y])=>[x*k+dx,y*k+dy])])[0],i===0));
      return result(parts(solid,stock));
    }
    const b=f.aperture,rim=frame==null?null:frame-stroke/2;
    if(rim!=null && !(rim>0))throw Error('Viền quá mỏng so với bù nét.');
    const left=rim??b.x0*k,right=c.width-(rim??(data.width-b.x1)*k);
    const bottom=rim??b.y0*k,top=c.height-(rim??(data.height-b.y1)*k);
    if(left>=right || bottom>=top)throw Error('Viền quá rộng so với tấm.');
    const box=R.rect(left,bottom,right,top);
    const tile=!pattern && (gap!=null || replace || data.parts.length===1)?lattice(f):null;
    if(gap!=null && !pattern && !tile)throw Error('Chọn Hoa văn nền trước khi đổi khoảng cách vòng trên mẫu này.');
    if(replace && !pattern && !tile)throw Error('Chưa nhận diện được nền lặp của mẫu này. Chọn Hoa văn nền trước khi thay cụm.');
    if(!tile && !pattern){
      const original=root.LofiDXFLayout.layoutOnly({...locked,frame:0,dxf_rim_mm:null},data),solid=stock.slice();
      const translated=r=>R.paths([r.map(([x,y])=>[x*k+dx,y*k+dy])])[0];
      const idx=data.parts.indexOf(f.stock);
      const cuts=R.clip(original.parts[idx].holes.map(translated),R.paths([box]),'ctIntersection');
      solid.push(...cuts.map(p=>p.slice().reverse()));
      for(const [i,p] of original.parts.entries())if(i!==idx){
        const aligned=[winding(translated(p.outer),true),...p.holes.map(r=>winding(translated(r),false))];
        solid.push(...R.clip(aligned,R.paths([box]),'ctIntersection'));
      }
      return result(parts(solid,stock));
    }
    const circles=(replace?[]:f.circles).map(r=>{
      const x=left+(r.x-b.x0)*(right-left)/(b.x1-b.x0);
      const y=bottom+(r.y-b.y0)*(top-bottom)/(b.y1-b.y0);
      const rad=c.dxf_circle_mm==null?r.outer*k:(c.dxf_circle_mm-stroke)/2;
      return {r,x,y,rad};
    });
    if(gap!=null){
      const mid=Math.floor(circles.length/2);
      const anchor=circles.length%2?circles[mid].x:(circles[mid-1].x+circles[mid].x)/2;
      // A positive stroke grows each outer edge by half the stroke.
      circles[0].x=0;
      for(let i=1;i<circles.length;i++)
        circles[i].x=circles[i-1].x+circles[i-1].rad+circles[i].rad+gap+stroke;
      const shift=anchor-(circles.length%2?circles[mid].x:(circles[mid-1].x+circles[mid].x)/2);
      for(const circle of circles)circle.x+=shift;
    }
    if(circles.some(({x,y,rad})=>!(rad>0 && Math.min(x-left,right-x,y-bottom,top-y)>rad)))
      throw Error('Vòng tròn chạm khung. Giảm khoảng cách, đường kính vòng hoặc bề rộng viền.');
    for(let i=0;i<circles.length;i++)for(let j=0;j<i;j++){
      const a=circles[i],b=circles[j];
      if(Math.hypot(a.x-b.x,a.y-b.y)<a.rad+b.rad-1e-7)throw Error('Hai vòng chồng nhau. Tăng khoảng cách giữa các vòng hoặc giảm mức bù mỏng.');
    }
    let holes=pattern?catalogOpenings(c,pattern,box):repeats(tile,box,k,dx,dy);
    if(circles.length){
      const disks=circles.map(c=>disk(c.x,c.y,c.rad,Math.max(96,Math.ceil(Math.PI*Math.sqrt(c.rad/.012)))));
      const intersecting=[],rest=[];
      for(const p of holes){
        const xs=p.map(q=>q.X/R.scale),ys=p.map(q=>q.Y/R.scale);
        const l=Math.min(...xs),r=Math.max(...xs),b=Math.min(...ys),t=Math.max(...ys);
        const hit=circles.some(c=>l<=c.x+c.rad&&r>=c.x-c.rad&&b<=c.y+c.rad&&t>=c.y-c.rad);
        (hit?intersecting:rest).push(p);
      }
      holes=pattern?R.clip(holes,R.paths(disks),'ctDifference'):rest.concat(R.clip(intersecting,R.paths(disks),'ctDifference'));
      const shaped=new Map();
      for(const {x,y,r,rad} of circles){
        const s=c.dxf_circle_mm==null?k:rad/r.outer;
        if(!shaped.has(s))shaped.set(s,decorate(s).parts);
        const decorated=shaped.get(s);
        const inside=ring=>ring.every(p=>Math.hypot(p[0]-r.x,p[1]-r.y)<=r.inner*1.011);
        const atCenter=ring=>R.paths([ring.map(p=>[x+(p[0]-r.x)*s,y+(p[1]-r.y)*s])])[0];
        f.stock.holes.forEach((ring,i)=>{
          if(inside(ring))holes.push(winding(atCenter(decorated[data.parts.indexOf(f.stock)].holes[i]),true));
        });
        for(const [i,part] of data.parts.entries())if(part!==f.stock && inside(part.outer)){
          holes.push(winding(atCenter(decorated[i].outer),false),...decorated[i].holes.map(h=>winding(atCenter(h),true)));
        }
      }
    }
    // At a crop or a cell seam two donor openings may share an edge.
    // Union before triangulation so that edge cannot become a zero-width web.
    holes=root.ClipperLib.Clipper.CleanPolygons(R.clip(holes,[],'ctUnion'),.00005*R.scale)
      .filter(p=>p.length>=3);
    if(holes.every(p=>root.ClipperLib.Clipper.Orientation(p))){
      return result([{outer:R.rect(0,0,c.width,c.height),
        holes:holes.map(p=>p.slice().reverse().map(q=>[q.X/R.scale,q.Y/R.scale]))}]);
    }
    return result(parts([...stock,...holes.map(p=>p.slice().reverse())],stock));
  }
  const cache=new WeakMap();
  function layout(c,data,f,frame,pattern){
    const key=JSON.stringify([c.width,c.height,c.dxf_lock_ratio,scale(c),frame,c.bar_adjust,c.dxf_circle_mm,c.dxf_text_gap_mm,c.dxf_ring_width_mm,c.dxf_ring_gap_mm,c.dxf_pattern_id,c.module,root.LofiDXFLayout.replacesCluster(c)]);
    const last=cache.get(data);
    if(last && last.key===key)return last.result;
    const result=build(c,data,f,frame,pattern);
    cache.set(data,{key,result});
    return result;
  }
  root.LofiDXFFree={scale,build:layout};
})(typeof window==='undefined'?globalThis:window);
