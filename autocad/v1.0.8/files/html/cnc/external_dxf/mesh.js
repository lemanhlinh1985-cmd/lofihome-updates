(function(root){
  'use strict';
  // Imported DXFs use their closed boundary loops for native extrusion. Earcut
  // still supplies real 3D preview triangles; no placeholder triangle is used.
  function build(inputLoops){
    const G=root.LofiCNCGeometry,ec=root.earcut;
    if(!ec || typeof ec.default!=='function' || typeof ec.deviation!=='function')throw Error('Chưa nạp bộ dựng hình CNC.');
    const loops=inputLoops.map((ring,index)=>(G.area(ring)>0)===(index===0)?ring.slice():ring.slice().reverse());
    const points=[],flat=[],starts=[];
    loops.forEach((ring,index)=>{if(index)starts.push(points.length);ring.forEach(point=>{points.push(point);flat.push(point[0],point[1]);});});
    const raw=ec.default(flat,starts,2),triangles=[];
    for(let i=0;i<raw.length;i+=3){
      const a=points[raw[i]],b=points[raw[i+1]],c=points[raw[i+2]];
      if((b[0]-a[0])*(c[1]-a[1])-(b[1]-a[1])*(c[0]-a[0])!==0)triangles.push(raw[i],raw[i+1],raw[i+2]);
    }
    const deviation=ec.deviation(flat,starts,2,triangles);
    if(!triangles.length || !Number.isFinite(deviation) || deviation>1e-7)throw Error('Biên dạng DXF không dựng được mặt kín.');
    return {loops,points,triangles,contour_prism:true};
  }
  root.LofiExternalDXFMesh={build};
})(typeof window==='undefined'?globalThis:window);
