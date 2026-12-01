/* Physical layout controls for the contours of an imported DXF. */
(function(root){
  'use strict';
  const cache=new WeakMap(),turn=2*Math.PI;
  const keys=['dxf_rim_mm','dxf_circle_mm','dxf_text_gap_mm','dxf_ring_width_mm','dxf_ring_gap_mm'];
  const defaultRingWidth=10;
  const radius=(p,c)=>Math.hypot(p[0]-c.x,p[1]-c.y);
  const titleError=message=>{throw Error(message);};
  function bounds(rings){
    const b={x0:Infinity,x1:-Infinity,y0:Infinity,y1:-Infinity};
    for(const ring of rings)for(const [x,y] of ring){
      b.x0=Math.min(b.x0,x);b.x1=Math.max(b.x1,x);b.y0=Math.min(b.y0,y);b.y1=Math.max(b.y1,y);
    }
    return b;
  }
  function contains(loop,x,y){
    let inside=false;
    for(let i=0,j=loop.length-1;i<loop.length;j=i++){
      const a=loop[i],b=loop[j];
      if((a[1]>y)!==(b[1]>y) && x<(b[0]-a[0])*(y-a[1])/(b[1]-a[1])+a[0])inside=!inside;
    }
    return inside;
  }
  function rectangular(part,w,h){
    if(!part.holes.length)return false;
    // DXF may retain collinear intermediate vertices on a rectangular stock.
    const rings=part.outer,eps=.0002;
    return [[0,0],[w,0],[w,h],[0,h]].every(q=>rings.some(p=>Math.hypot(p[0]-q[0],p[1]-q[1])<eps)) &&
      rings.every((p,i)=>{const q=rings[(i+1)%rings.length];
        return [0,w].some(x=>Math.abs(p[0]-x)<eps&&Math.abs(q[0]-x)<eps)||
               [0,h].some(y=>Math.abs(p[1]-y)<eps&&Math.abs(q[1]-y)<eps);});
  }
  function seed(p,q,t){
    const x=q[0]-p[0],y=q[1]-p[1],u=t[0]-p[0],v=t[1]-p[1],det=2*(x*v-y*u);
    if(Math.abs(det)<1e-9)return null;
    const a=x*x+y*y,b=u*u+v*v,dx=(a*v-b*y)/det,dy=(x*b-u*a)/det;
    return {x:p[0]+dx,y:p[1]+dy,inner:Math.hypot(dx,dy)};
  }
  function findCircles(parts,w,h){
    const rings=parts.flatMap(p=>[p.outer,...p.holes]);
    const boxed=rings.map(r=>({r,b:bounds([r])}));
    const material=(x,y)=>boxed.reduce((inside,{r,b})=>
      x>=b.x0&&x<=b.x1&&y>=b.y0&&y<=b.y1&&contains(r,x,y)?!inside:inside,false);
    const side=Math.min(w,h),bucketSize=Math.max(.03,side*.009),votes=new Map();
    // Fit contiguous arc samples. Both a surrounding material band and a
    // second, concentric cut boundary must support a center before it is used.
    for(const r of rings){
      const n=r.length;
      for(let i=0;i<n;i++){
        for(const d of [3,5,8]){
          if(2*d>=n)continue;
          const p=r[i],t=r[(i+2*d)%n],c=seed(p,r[(i+d)%n],t);
          if(!c || c.inner<.055*side || c.inner>.49*side || Math.hypot(p[0]-t[0],p[1]-t[1])<.43*c.inner)continue;
          let valid=true;
          for(let k=1;k<2*d;k++)if(Math.abs(radius(r[(i+k)%n],c)-c.inner)>Math.max(.012,c.inner*.004)){valid=false;break;}
          if(!valid)continue;
          const key=[c.x,c.y,c.inner].map(a=>Math.round(a/bucketSize)).join(',');
          const bin=votes.get(key)||{n:0,x:0,y:0,inner:0};
          bin.n++;bin.x+=c.x;bin.y+=c.y;bin.inner+=c.inner;votes.set(key,bin);break;
        }
      }
    }
    const points=rings.flat(),found=[],tried=[];
    for(const b of [...votes.values()].filter(b=>b.n>=3).sort((a,b)=>b.n-a.n).slice(0,48)){
      const c={x:b.x/b.n,y:b.y/b.n,inner:b.inner/b.n};
      if(tried.some(p=>Math.hypot(c.x-p.x,c.y-p.y)<.05*c.inner && Math.abs(c.inner-p.inner)<.045*c.inner))continue;
      tried.push(c);
      // Least-squares circle refinement using radial residuals and angular
      // bins. Each sector votes once irrespective of the DXF sampling density.
      for(let j=0;j<4;j++){
        const list=new Map();
        for(const p of points){
          const dx=p[0]-c.x,dy=p[1]-c.y,r=Math.hypot(dx,dy),e=r-c.inner;
          if(r===0||Math.abs(e)>Math.max(.018,c.inner*(j===0?.025:.009)))continue;
          const i=Math.floor((Math.atan2(dy,dx)+Math.PI)*48/turn)%48;
          if(!list.has(i)||Math.abs(e)<Math.abs(list.get(i).e))list.set(i,{ux:dx/r,uy:dy/r,e});
        }
        if(list.size<16)break;
        let ax=0,ay=0,ar=0;
        for(const v of list.values()){ax+=v.e*v.ux;ay+=v.e*v.uy;ar+=v.e;}
        c.x+=2*ax/list.size;c.y+=2*ay/list.size;c.inner+=ar/list.size;
      }
      const samples=points.map(p=>({r:radius(p,c),a:Math.floor((Math.atan2(p[1]-c.y,p[0]-c.x)+Math.PI)*48/turn)%48}));
      const eps=Math.max(.015,c.inner*.006),bands=new Map(),innerBins=new Set();
      for(const pt of samples){
        if(Math.abs(pt.r-c.inner)<=eps)innerBins.add(pt.a);
        if(pt.r<c.inner+2*eps||pt.r>1.5*c.inner)continue;
        const k=Math.round(pt.r/eps);
        for(const j of [k-1,k,k+1]){
          const set=bands.get(j)||new Set();set.add(pt.a);bands.set(j,set);
        }
      }
      if(innerBins.size<24)continue;
      for(const [k,angles] of [...bands].sort((a,b)=>b[1].size-a[1].size)){
        if(angles.size<18)break;
        const near=samples.filter(p=>Math.abs(p.r-k*eps)<1.55*eps).sort((a,b)=>a.r-b.r);
        if(!near.length)continue;
        const outer=near[Math.floor(near.length/2)].r;
        let inside=0,openInner=0,openOuter=0;
        for(let i=0;i<48;i++){
          const a=turn*(i+.37)/48,dx=Math.cos(a),dy=Math.sin(a);
          const at=r=>material(c.x+r*dx,c.y+r*dy);
          if(at((outer+c.inner)/2))inside++;
          if(!at(c.inner-2*eps))openInner++;
          if(!at(outer+2*eps))openOuter++;
        }
        if(inside<47||openInner<19||openOuter<13)continue;
        if(!found.some(p=>Math.hypot(c.x-p.x,c.y-p.y)<p.outer+outer))found.push({...c,outer});
        break;
      }
    }
    return found.sort((a,b)=>a.x-b.x||a.y-b.y);
  }
  function profile(data){
    if(cache.has(data))return cache.get(data);
    const stock=data.parts.find(p=>rectangular(p,data.width,data.height));
    const aperture=stock?bounds(stock.holes):null;
    const circles=findCircles(data.parts,data.width,data.height);
    const result={stock,aperture,circles};cache.set(data,result);return result;
  }
  function nativeValues(c,data){
    const free=c.dxf_lock_ratio===false && c.outline==='rectangle';
    const f=profile(data),sx=free?root.LofiDXFFree.scale(c):c.width/data.width,sy=free?sx:c.height/data.height,b=f.aperture,stroke=(c.bar_adjust||0);
    const row=f.circles;
    let ringGap=null;
    if(b && c.outline==='rectangle' && row.length>=2 &&
        Math.max(...row.map(r=>r.y))-Math.min(...row.map(r=>r.y))<Math.min(...row.map(r=>r.outer))*.25){
      const frame=frameWidth(c,data);
      const physicalRim=frame==null?null:frame-stroke/2;
      const innerWidth=c.width-(physicalRim==null?(data.width-b.x1+b.x0)*sx:2*physicalRim);
      const projected=(free || c.dxf_pattern_id)?innerWidth/(b.x1-b.x0):sx;
      const diameter=r=>c.dxf_circle_mm??(2*r.outer*sx+stroke);
      const gaps=row.slice(1).map((r,i)=>(r.x-row[i].x)*projected-(diameter(row[i])+diameter(r))/2);
      ringGap=gaps.reduce((sum,gap)=>sum+gap,0)/gaps.length;
    }
    return {ringGap,frame:b?Math.min(b.x0*sx,(data.width-b.x1)*sx,b.y0*sy,(data.height-b.y1)*sy)+stroke/2:null,
      circle:f.circles.length?2*f.circles[0].outer*sx+stroke:null,count:f.circles.length,
      ringWidth:f.circles.length===3?(f.circles[0].outer-f.circles[0].inner)*sx+stroke:null};
  }
  // Older saved panels may only have the common frame field. For full-sheet
  // rectangular artwork it is a finished width, measured after scaling.
  function frameWidth(c,data){
    if(c.frame_equal!==false && c.outline==='rectangle' && c.frame>0 &&
        data.full_panel===true && profile(data).stock){
      // The native editor stops at 1000 mm. The DXF input can exceed it.
      if(c.frame===1000 && c.dxf_rim_mm>1000)return c.dxf_rim_mm;
      return c.frame;
    }
    return c.dxf_rim_mm;
  }
  // Radius, in source coordinates, of an ellipse inset a physical distance
  // on the finished panel. A free aspect ratio requires a parallel offset,
  // whose support planes are shifted along their unit normals.
  function innerRadius(outer,sx,sy,inset){
    const minor=Math.min(sx,sy)*outer;
    if(!(inset>0 && inset<minor))titleError('Bề rộng viền vòng phải lớn hơn bù nét và nhỏ hơn bán kính vòng.');
    if(Math.abs(sx-sy)*outer<0.001)return ()=>outer-inset/sx;
    const planes=[];
    const steps=Math.max(180,Math.min(1440,Math.ceil(Math.PI*Math.sqrt(Math.max(sx,sy)*outer/.015))));
    for(let i=0;i<steps;i++){
      const a=i*turn/steps,x=sx*Math.cos(a),y=sy*Math.sin(a);
      planes.push([x,y,outer*Math.hypot(x,y)-inset]);
    }
    return (ux,uy)=>{
      let reach=outer;
      for(const [x,y,h] of planes){
        const dot=x*ux+y*uy;
        if(dot>0)reach=Math.min(reach,h/dot);
      }
      return reach;
    };
  }
  const clusterUid=c=>'dxf-cluster-'+c.id;
  function replacesCluster(c){
    return (c.items||[]).some(item=>item.uid===clusterUid(c));
  }
  function clusterPlacement(c,data,item,round){
    if(!data)return null;
    const f=profile(data);
    if(!f.stock || f.circles.length!==3 || c.mode!=='pattern' || c.full_panel===false || c.outline!=='rectangle')return null;
    const k=c.dxf_lock_ratio===false?root.LofiDXFFree.scale(c):c.width/data.width;
    const frame=frameWidth(c,data),b=f.aperture,rim=frame==null?null:frame-(c.bar_adjust||0)/2;
    const left=rim??b.x0*k,right=c.width-(rim??(data.width-b.x1)*k);
    const bottom=rim??b.y0*k,top=c.height-(rim??(data.height-b.y1)*k);
    const disks=f.circles.map(r=>({
      x:left+(r.x-b.x0)*(right-left)/(b.x1-b.x0),
      y:bottom+(r.y-b.y0)*(top-bottom)/(b.y1-b.y0),
      radius:c.dxf_circle_mm==null?r.outer*k:c.dxf_circle_mm/2
    }));
    const x0=Math.max(left,Math.min(...disks.map(r=>r.x-r.radius))),x1=Math.min(right,Math.max(...disks.map(r=>r.x+r.radius)));
    const y0=Math.max(bottom,Math.min(...disks.map(r=>r.y-r.radius))),y1=Math.min(top,Math.max(...disks.map(r=>r.y+r.radius)));
    const aspect=round?1:item.width/item.height;
    const width=Math.min(x1-x0,(y1-y0)*aspect),height=width/aspect;
    if(Math.min(width,height)<5)throw Error('Không đủ chỗ cho họa tiết thay cụm. Tăng khổ tấm hoặc giảm viền.');
    const uid=clusterUid(c);
    return {uid,index:c.items.findIndex(v=>v.uid===uid),x:(x0+x1)/2,y:(y0+y1)/2,width,height};
  }
  function apply(c,data,pattern){
    if(!/^patterns__dxf_/.test(c.id)||c.mode!=='pattern'||c.full_panel===false)return data;
    const finishedRim=frameWidth(c,data);
    const f=profile(data);
    if(c.outline==='rectangle' && (c.dxf_lock_ratio===false || c.dxf_pattern_id || c.dxf_ring_gap_mm!=null || replacesCluster(c))){
      if(c.dxf_pattern_id && (!pattern || pattern.id!==c.dxf_pattern_id))titleError('Chưa nạp được mẫu hoa văn Hình học đã chọn.');
      return root.LofiDXFFree.build(c,data,f,finishedRim,pattern);
    }
    const widthValue=c.dxf_ring_width_mm;
    const band=f.circles.length===3 && c.outline!=='custom' && widthValue!=='native'?
      (widthValue==null?defaultRingWidth:widthValue):null;
    if(finishedRim==null && band==null && !keys.some(k=>c[k]!=null && c[k]!=='native'))return data;
    if(finishedRim!=null)c=Object.assign({},c,{dxf_rim_mm:finishedRim});
    const sx=c.width/data.width,sy=c.height/data.height,stroke=c.bar_adjust||0;
    for(const k of keys){
      if(k==='dxf_ring_width_mm' && c[k]==='native')continue;
      if(c[k]!=null&&(!Number.isFinite(c[k])||c[k]<0))titleError('Thông số viền và vòng tròn phải là số không âm.');
    }
    if(band!=null && !(band>0))titleError('Nhập bề rộng viền vòng lớn hơn 0 mm.');
    const diameter=c.dxf_circle_mm,gap=c.dxf_text_gap_mm||0;
    if((diameter!=null||gap)&&!f.circles.length)titleError('Mẫu này chưa nhận diện được vòng tròn.');
    const active=diameter!=null||gap>0||band!=null;
    const circles=f.circles.map(r=>{
      const next=diameter!=null?(diameter-stroke)/(2*sx):r.outer,scale=next/r.outer;
      const opening=band==null?null:innerRadius(next,sx,sy,band-stroke);
      const innerX=opening?opening(1,0):r.inner*scale;
      const letterScale=1-gap/(innerX*sx);
      if(!(next>0 && letterScale>.02))titleError('Khoảng hở chữ quá lớn so với đường kính vòng.');
      return {...r,next,scale,opening,letterScale,extent:Math.max(next,r.outer)};
    });
    const old=f.aperture||{x0:0,y0:0,x1:data.width,y1:data.height};
    let b=old,parts=data.parts;
    if(c.dxf_rim_mm!=null){
      if(!f.stock)titleError('Mẫu DXF cần có khung chữ nhật bao quanh các lỗ để chỉnh viền.');
      const rim=c.dxf_rim_mm-stroke/2;
      if(!(rim>0))titleError('Viền quá mỏng so với bù nét. Tăng viền hoặc giảm bù nét.');
      b={x0:rim/sx,x1:data.width-rim/sx,y0:rim/sy,y1:data.height-rim/sy};
      if(b.x0>=b.x1 || b.y0>=b.y1)titleError('Viền quá rộng so với tấm.');
      if(circles.some(r=>Math.min(r.x-b.x0,b.x1-r.x,r.y-b.y0,b.y1-r.y)<=r.extent))
        titleError('Viền ngoài chạm vòng tròn. Giảm bề rộng viền hoặc đường kính vòng.');
      parts=root.LofiDXFRim.fit(data,f.stock,old,b,f.circles);
    }
    if(!active)return Object.assign({},data,{parts});
    if(active)for(const r of circles){
      r.limit=Math.min(r.x-b.x0,b.x1-r.x,r.y-b.y0,b.y1-r.y,...circles.filter(o=>o!==r).map(o=>Math.hypot(o.x-r.x,o.y-r.y)/2));
      if(r.next!==r.outer && r.extent>=r.limit-.001)titleError('Vòng tròn chạm khung hoặc vòng kế bên. Giảm đường kính vòng hoặc bề rộng viền.');
    }
    function project(p,inner,letter){
      const [x,y]=p;
      for(const r of circles){
        const dx=x-r.x,dy=y-r.y,dist=Math.hypot(dx,dy);
        if(inner!==r && dist>=r.limit)continue;
        let k=r.scale;
        if(inner===r && r.opening)k=dist?r.opening(dx/dist,dy/dist)/r.inner:r.scale;
        else if(dist>r.outer && r.next!==r.outer)k=(r.next+(dist-r.outer)*(r.limit-r.next)/(r.limit-r.outer))/dist;
        if(letter && inner===r)k*=r.letterScale;
        return [r.x+dx*k,r.y+dy*k];
      }
      return [x,y];
    }
    const warp=ring=>{
      const inner=(gap || band!=null)?circles.find(r=>ring.every(p=>radius(p,r)<=r.inner*1.011)):null;
      // Inside each opening, the circular boundary and the letter outline
      // meet at the two sides of each original bridge. Keep both images of
      // those vertices to extend the existing bridge when the text shrinks.
      const types=inner && gap?ring.map((p,i)=>{
        const q=ring[(i+1)%ring.length],mid=[(p[0]+q[0])/2,(p[1]+q[1])/2],tol=inner.inner*.008;
        return !(Math.abs(radius(p,inner)-inner.inner)<tol && Math.abs(radius(q,inner)-inner.inner)<tol &&
          Math.abs(radius(mid,inner)-inner.inner)<tol*1.4);
      }):null;
      const out=[];
      for(let i=0;i<ring.length;i++){
        const p=ring[i],q=ring[(i+1)%ring.length],letter=types&&types[i];
        if(types&&types[(i+ring.length-1)%ring.length]!==letter)out.push(project(p,inner,!letter));
        out.push(project(p,inner,letter));
        // Sample long edges only near moving radial supports. An original
        // straight lattice segment can pass through a circle's blend band.
        if(active&&!inner && circles.some(r=>r.next!==r.outer &&
          Math.min(p[0],q[0])<=r.x+r.limit&&Math.max(p[0],q[0])>=r.x-r.limit&&
          Math.min(p[1],q[1])<=r.y+r.limit&&Math.max(p[1],q[1])>=r.y-r.limit)){
          const step=Math.min(...circles.map(r=>r.outer))/5,n=Math.ceil(Math.hypot(q[0]-p[0],q[1]-p[1])/step);
          for(let j=1;j<n;j++)out.push(project([p[0]+(q[0]-p[0])*j/n,p[1]+(q[1]-p[1])*j/n],inner,letter));
        }
      }
      return out;
    };
    return Object.assign({},data,{dxf_ring_adjusted:band!=null,parts:parts.map(p=>({outer:rectangular(p,data.width,data.height)?p.outer:warp(p.outer),holes:p.holes.map(warp)}))});
  }
  // SketchUp cannot extrude two through-holes touching at a single vertex
  // as one manifold face. Separate just that tip on the smaller opening,
  // before smoothing and before the preview/export paths diverge.
  function finished(c,source,pattern){
    const data=apply(c,source,pattern);
    if(!/^patterns__dxf_/.test(c.id) || c.mode!=='pattern' || c.full_panel===false)return data;
    const R=root.LofiDXFRim,C=root.ClipperLib.Clipper,sx=c.width/data.width,sy=c.height/data.height;
    let changed=false;
    const parts=data.parts.map(part=>{
      if(part.holes.length<2)return part;
      const owners=new Map(),masks=new Map();
      const paths=R.paths(part.holes),areas=paths.map(p=>Math.abs(C.Area(p)));
      part.holes.forEach((hole,i)=>hole.forEach(([x,y])=>{
        const key=Math.round(x*sx*10000)+','+Math.round(y*sy*10000);
        const other=owners.get(key);
        if(other==null){owners.set(key,i);return;}
        if(other===i)return;
        const small=areas[i]<areas[other]?i:other,big=small===i?other:i;
        owners.set(key,big);
        if(!masks.has(small))masks.set(small,[]);
        const rx=.04/sx,ry=.04/sy;
        masks.get(small).push(R.rect(x-rx,y-ry,x+rx,y+ry));
      }));
      if(!masks.size)return part;
      changed=true;
      const holes=part.holes.flatMap((hole,i)=>{
        if(!masks.has(i))return [hole];
        return R.clip([paths[i]],R.paths(masks.get(i)),'ctDifference').map(p=>{
          if(C.Orientation(p)!==C.Orientation(paths[i]))p.reverse();
          return p.map(q=>[q.X/R.scale,q.Y/R.scale]);
        });
      });
      return {...part,holes};
    });
    return changed?{...data,parts}:data;
  }
  root.LofiDXFLayout={profile,nativeValues,frameWidth,apply:finished,layoutOnly:apply,keys,defaultRingWidth,clusterPlacement,replacesCluster};
})(typeof window==='undefined'?globalThis:window);
