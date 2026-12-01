/* Rebuild a rectangular stock rim by cropping or continuing its cutouts.
   All operations take place in the original DXF coordinate system. */
(function(root){
  'use strict';
  const scale=100000,extendedCache=new WeakMap();
  const shifted=(ring,dx,dy)=>ring.map(p=>[p[0]+dx,p[1]+dy]);
  const rect=(x0,y0,x1,y1)=>[[x0,y0],[x1,y0],[x1,y1],[x0,y1]];
  const rectangle=b=>rect(b.x0,b.y0,b.x1,b.y1);
  function paths(rings){
    return rings.map(ring=>ring.map(p=>({X:Math.round(p[0]*scale),Y:Math.round(p[1]*scale)})));
  }
  function clip(subject,mask,op){
    if(!subject.length)return [];
    const C=root.ClipperLib,engine=new C.Clipper(),out=[];
    engine.StrictlySimple=true;
    engine.AddPaths(subject,C.PolyType.ptSubject,true);
    if(mask.length)engine.AddPaths(mask,C.PolyType.ptClip,true);
    if(!engine.Execute(C.ClipType[op],out,C.PolyFillType.pftNonZero,C.PolyFillType.pftNonZero))throw Error('Không ghép được hoa văn tại mép viền.');
    return out;
  }
  function inside(r,x,y){
    let hit=false;
    for(let i=0,j=r.length-1;i<r.length;j=i++){
      const p=r[i],q=r[j];
      if((p[1]>y)!==(q[1]>y)&&x<(q[0]-p[0])*(y-p[1])/(q[1]-p[1])+p[0])hit=!hit;
    }
    return hit;
  }
  function periods(stock,b,circles){
    const w=b.x1-b.x0,h=b.y1-b.y0,short=Math.min(w,h),tol=Math.max(.0005,short*.0009);
    const clear=(x,y)=>x>b.x0+tol&&x<b.x1-tol&&y>b.y0+tol&&y<b.y1-tol&&
      !circles.some(r=>Math.hypot(x-r.x,y-r.y)<r.outer+2*tol);
    const groups=new Map(),boxes=[];
    for(const r of stock.holes){
      let x0=Infinity,x1=-Infinity,y0=Infinity,y1=-Infinity;
      for(let i=0;i<r.length;i++){
        const p=r[i],a=r[(i+r.length-1)%r.length],z=r[(i+1)%r.length];
        x0=Math.min(x0,p[0]);x1=Math.max(x1,p[0]);y0=Math.min(y0,p[1]);y1=Math.max(y1,p[1]);
        if(!clear(...p))continue;
        const vx=a[0]-p[0],vy=a[1]-p[1],ux=z[0]-p[0],uy=z[1]-p[1];
        const la=Math.hypot(vx,vy),lz=Math.hypot(ux,uy);
        if(Math.min(la,lz)<short*.007||Math.abs(ux*vy-uy*vx)<.18*la*lz)continue;
        const angle=(x,y)=>(Math.round(Math.atan2(y,x)*90/Math.PI)+180)%180;
        const key=angle(vx,vy)+','+angle(ux,uy);
        if(!groups.has(key))groups.set(key,[]);
        groups.get(key).push(p);
      }
      boxes.push({r,x0,x1,y0,y1});
    }
    const containsVoid=(x,y)=>boxes.some(o=>x>=o.x0&&x<=o.x1&&y>=o.y0&&y<=o.y1&&inside(o.r,x,y));
    const directions=[new Map(),new Map()];
    for(const group of groups.values()){
      const step=Math.max(1,Math.ceil(group.length/500));
      for(let i=0;i<group.length;i+=step)for(let j=i+step;j<group.length;j+=step){
        const dx=group[j][0]-group[i][0],dy=group[j][1]-group[i][1];
        const axis=Math.abs(dx)>=Math.abs(dy)?0:1,along=axis?dy:dx,across=axis?dx:dy;
        if(Math.abs(across)>Math.max(tol*2,Math.abs(along)*.008)||Math.abs(along)<short*.043||Math.abs(along)>(axis?h:w)*.84)continue;
        const key=Math.round(Math.abs(along)/(3*tol)),map=directions[axis],v=map.get(key)||{dx:0,dy:0,n:0};
        v.dx+=dx*Math.sign(along);v.dy+=dy*Math.sign(along);v.n++;map.set(key,v);
      }
    }
    const sample=[];
    for(let j=0;j<27;j++)for(let i=0;i<45;i++){
      const x=b.x0+w*(i+.31+(j%3)*.12)/45,y=b.y0+h*(j+.27+(i%5)*.11)/27;
      if(clear(x,y))sample.push([x,y,containsVoid(x,y)]);
    }
    const result=directions.map((votes,axis)=>{
      const candidates=[...votes.values()].filter(v=>v.n>=5).sort((a,z)=>z.n-a.n).slice(0,24)
        .map(v=>[v.dx/v.n,v.dy/v.n]).sort((a,z)=>a[axis]-z[axis]);
      for(const v of candidates){
        let match=0,total=0,cut=0;
        for(const [x,y,voidHere] of sample){
          const u=x+v[0],t=y+v[1];if(!clear(u,t))continue;
          total++;if(voidHere)cut++;if(voidHere===containsVoid(u,t))match++;
        }
        if(total>=70&&cut>=14&&total-cut>=14&&match/total>=.993)return v;
      }
      return null;
    });
    return result;
  }
  // For nonrepeating artwork, carry each opening's two actual cut lines
  // through the exposed band. Intersect converging lines at their tip.
  function extensions(stock,b,t){
    const out=[],old=[b.x0,b.x1,b.y0,b.y1],dest=[t.x0,t.x1,t.y0,t.y1],eps=.00021;
    for(const ring of stock.holes){
      const n=ring.length;
      for(let i=0;i<n;i++)for(let side=0;side<4;side++){
        const axis=side<2?0:1,along=1-axis,sign=side%2?1:-1;
        if((dest[side]-old[side])*sign<=0)continue;
        const p=ring[i],q=ring[(i+1)%n];
        if(Math.abs(p[axis]-old[side])>eps||Math.abs(q[axis]-old[side])>eps)continue;
        function end(v,index,dir){
          let next=ring[(index+n)%n];
          for(let k=0;k<n && Math.abs(next[axis]-v[axis])<eps;k++){index+=dir;next=ring[(index+n*2)%n];}
          const den=v[axis]-next[axis];
          if(Math.abs(den)<eps)return v.slice();
          const projected=v.slice();projected[axis]=dest[side];
          projected[along]+=(v[along]-next[along])*(dest[side]-v[axis])/den;
          return projected;
        }
        const a=end(p,i-1,-1),z=end(q,i+2,1),start=q[along]-p[along],finish=z[along]-a[along];
        if(Math.abs(start)<eps)continue;
        if(start*finish<0){
          const f=start/(start-finish);
          out.push([p,q,[p[0]+(a[0]-p[0])*f,p[1]+(a[1]-p[1])*f]]);
        }else out.push([p,q,z,a]);
      }
      for(const p of ring)for(const x of ['x0','x1'])for(const y of ['y0','y1']){
        if(Math.abs(p[0]-b[x])<eps&&Math.abs(p[1]-b[y])<eps&&
          (t[x]-b[x])*(x==='x0'?-1:1)>0&&(t[y]-b[y])*(y==='y0'?-1:1)>0)
          out.push(rect(Math.min(t[x],b[x]),Math.min(t[y],b[y]),Math.max(t[x],b[x]),Math.max(t[y],b[y])));
      }
    }
    return paths(out).map(r=>root.ClipperLib.Clipper.Orientation(r)?r:r.reverse());
  }
  function pathBounds(r){
    let x0=Infinity,x1=-Infinity,y0=Infinity,y1=-Infinity;
    for(const p of r){x0=Math.min(x0,p.X);x1=Math.max(x1,p.X);y0=Math.min(y0,p.Y);y1=Math.max(y1,p.Y);}
    return {x0,x1,y0,y1};
  }
  function extended(data,stock,old,circles){
    if(extendedCache.has(stock))return extendedCache.get(stock);
    const target={x0:0,x1:data.width,y0:0,y1:data.height};
    const original=paths(stock.holes),boxes=original.map(pathBounds);
    const kept=clip(original,[],'ctUnion');
    let bare=clip(paths([rectangle(target)]),paths([rectangle(old)]),'ctDifference');
    if(bare.length){
      const [vx,vy]=periods(stock,old,circles);
      const shifts=[];
      // Copy unchanged parallel repeats into the new band only. Circular
      // medallions are excluded from every donor, including their lettering.
      const nx=vx?Math.min(20,Math.ceil((target.x1-target.x0)/vx[0])):0;
      const ny=vy?Math.min(20,Math.ceil((target.y1-target.y0)/vy[1])):0;
      for(let i=-nx;i<=nx;i++)for(let j=-ny;j<=ny;j++){
        if((!i&&!j)||(i&&!vx)||(j&&!vy))continue;
        const dx=i*(vx?vx[0]:0)+j*(vy?vy[0]:0),dy=i*(vx?vx[1]:0)+j*(vy?vy[1]:0);
        if(old.x0+dx>=target.x1||old.x1+dx<=target.x0||old.y0+dy>=target.y1||old.y1+dy<=target.y0)continue;
        shifts.push({dx,dy});
      }
      shifts.sort((a,z)=>Math.hypot(a.dx,a.dy)-Math.hypot(z.dx,z.dy));
      for(const {dx,dy} of shifts){
        if(!bare.length)break;
        let patch=clip(bare,paths([shifted(rectangle(old),dx,dy)]),'ctIntersection');
        if(!patch.length)continue;
        if(circles.length){
          const masks=circles.map(r=>Array.from({length:48},(_,i)=>{
            const a=i*Math.PI/24,s=r.outer*1.007;
            return [r.x+dx+s*Math.cos(a),r.y+dy+s*Math.sin(a)];
          }));
          patch=clip(patch,paths(masks),'ctDifference');
        }
        if(!patch.length)continue;
        const tx=Math.round(dx*scale),ty=Math.round(dy*scale);
        const ranges=patch.map(pathBounds);
        const donor=original.filter((_,i)=>ranges.some(b=>boxes[i].x1+tx>=b.x0 && boxes[i].x0+tx<=b.x1 &&
          boxes[i].y1+ty>=b.y0 && boxes[i].y0+ty<=b.y1)).map(r=>r.map(p=>({X:p.X+tx,Y:p.Y+ty})));
        kept.push(...clip(donor,patch,'ctIntersection'));
        bare=clip(bare,patch,'ctDifference');
      }
      if(bare.length)kept.push(...clip(extensions(stock,old,target),bare,'ctIntersection'));
    }
    const all=clip(kept,[],'ctUnion');
    extendedCache.set(stock,all);return all;
  }
  function fit(data,stock,old,target,circles){
    const outside=target.x0<old.x0||target.x1>old.x1||target.y0<old.y0||target.y1>old.y1;
    const cuts=outside?extended(data,stock,old,circles):paths(stock.holes);
    const kept=clip(cuts,paths([rectangle(target)]),'ctIntersection');
    const C=root.ClipperLib,tree=new C.PolyTree(),engine=new C.Clipper(),parts=[];
    const path=(r,positive)=>{const p=paths([r])[0];return C.Clipper.Orientation(p)===positive?p:p.reverse();};
    const solid=[path(stock.outer,true),...kept.map(r=>r.reverse())];
    for(const p of data.parts)if(p!==stock)solid.push(path(p.outer,true),...p.holes.map(r=>path(r,false)));
    engine.StrictlySimple=true;
    engine.AddPaths(solid,C.PolyType.ptSubject,true);
    if(!engine.Execute(C.ClipType.ctUnion,tree,C.PolyFillType.pftNonZero,C.PolyFillType.pftNonZero))throw Error('Không dựng được đường bao viền DXF.');
    const xy=r=>r.map(p=>[p.X/scale,p.Y/scale]);
    for(let node=tree.GetFirst();node;node=node.GetNext())if(!node.IsHole()){
      parts.push({outer:xy(node.Contour()),holes:node.Childs().map(h=>xy(h.Contour()))});
    }
    return parts;
  }
  root.LofiDXFRim={fit,periods,clip,paths,rect,scale};
})(typeof window==='undefined'?globalThis:window);
