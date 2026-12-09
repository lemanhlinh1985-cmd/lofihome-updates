(function (root) {
  'use strict';

  const editor = 'kdv_three_zone';
  const name = 'Khung đa vùng';
  const scale = 10000;
  const tolerance = .001;
  const sides = ['left', 'right', 'top', 'bottom'];
  const dimensions = ['width', 'height', 'depth', 'upperCenter', 'upperRail',
    'lowerCenter', 'lowerRail'];
  const validMeasure = (value, minimum) =>
    typeof value === 'number' && Number.isFinite(value) && value >= minimum && value <= 100000;

  function openings(frame) {
    const spans = [];
    let cap = frame.height - frame.top;
    for (const rail of ['upper', 'lower']) {
      const title = rail === 'upper' ? 'Upper' : 'Lower';
      if (frame['omit' + title]) continue;
      const center = frame[rail + 'Center'];
      const half = frame[rail + 'Rail'] / 2;
      spans.push([center + half, cap]);
      cap = center - half;
    }
    spans.push([frame.bottom, cap]);
    return spans.map(([base, top], index) => {
      const zone = frame.zones[index];
      const x = frame.left + zone.left;
      const y = base + zone.bottom;
      return [x, y, frame.width - frame.right - zone.right - x, top - zone.top - y];
    });
  }

  function validateFrame(frame, index) {
    const label = 'Khung ' + (index + 1);
    if (!frame || !dimensions.every(key => validMeasure(frame[key], .5))) {
      throw Error(label + ' có kích thước chưa hợp lệ.');
    }
    if (!sides.every(key => frame[key] === 0 || validMeasure(frame[key], .5))) {
      throw Error(label + ' có viền chưa hợp lệ.');
    }
    const flags = ['omitUpper', 'omitLower', 'joinArt', 'joinFrames', 'linkEdges'];
    if (flags.some(key => frame[key] !== undefined && typeof frame[key] !== 'boolean') ||
        (frame.linkEdges && new Set(sides.map(key => frame[key])).size !== 1)) {
      throw Error(label + ' có tùy chọn viền hoặc đố chưa hợp lệ.');
    }
    const count = 3 - Number(!!frame.omitUpper) - Number(!!frame.omitLower);
    if (!Array.isArray(frame.zones) || frame.zones.length !== count ||
        frame.zones.some(zone => !zone || !sides.every(key => validMeasure(zone[key], 0)))) {
      throw Error(label + ' có thông số vùng chưa hợp lệ.');
    }
    const areas = openings(frame);
    if (areas.some(([x, y, w, h]) => x < 0 || y < 0 || w < .5 || h < .5 ||
        x + w > frame.width + tolerance || y + h > frame.height + tolerance)) {
      throw Error(label + ' phải còn ít nhất 0,5 mm theo mỗi chiều ở từng vùng.');
    }
    return areas;
  }

  function cleanZone(zone) {
    const { _solids, _raised, ...settings } = zone;
    return settings;
  }

  function cleanFrames(frames) {
    return frames.map(frame => {
      const { _joined, zones, zoneMemory, ...settings } = frame;
      if (zoneMemory) {
        settings.zoneMemory = Object.fromEntries(Object.entries(zoneMemory)
          .map(([key, zone]) => [key, cleanZone(zone)]));
      }
      return { ...settings, zones: zones.map(cleanZone) };
    });
  }

  function body(frame, areas) {
    const clipper = root.ClipperLib;
    const panel = root.LofiCNCPanel;
    if (!clipper || !panel?.solidParts) throw Error('Chưa nạp bộ dựng hình LOFIHOME.');

    const point = (x, y) => ({ X: Math.round(x * scale), Y: Math.round(y * scale) });
    const rectangle = ([x, y, w, h]) =>
      [point(x, y), point(x + w, y), point(x + w, y + h), point(x, y + h)];
    const clip = new clipper.Clipper(clipper.Clipper.ioStrictlySimple);
    clip.AddPath(rectangle([0, 0, frame.width, frame.height]), clipper.PolyType.ptSubject, true);
    clip.AddPaths(areas.map(rectangle), clipper.PolyType.ptClip, true);
    const paths = [];
    if (!clip.Execute(clipper.ClipType.ctDifference, paths,
      clipper.PolyFillType.pftNonZero, clipper.PolyFillType.pftNonZero)) {
      throw Error('Không tạo được đường bao của khung.');
    }
    return panel.solidParts(paths).map(({ outer, holes }) =>
      ({ mesh: { loops: [outer, ...holes] }, z: 0, depth: frame.depth }));
  }

  function ringArea(loop) {
    return loop.reduce((sum, [x, y], index) => {
      const [nextX, nextY] = loop[(index + 1) % loop.length];
      return sum + x * nextY - y * nextX;
    }, 0) / 2;
  }

  function append(contours, rows, [x, y, width, height], z, permittedDepths) {
    if (!Array.isArray(rows) || !rows.length || rows.length > 1024) {
      throw Error('Thiếu đường bao của vùng hoặc khung đã nối.');
    }
    for (const row of rows) {
      const loops = row?.mesh?.loops;
      if (!Array.isArray(loops) || !loops.length || !Number.isFinite(row.z) ||
          Math.abs(row.z - z) > tolerance || !validMeasure(row.depth, .001) ||
          !permittedDepths.some(depth => Math.abs(row.depth - depth) <= tolerance)) {
        throw Error('Độ dày hoặc đường bao hoa văn không khớp với khung.');
      }
      contours.push({
        z,
        depth: row.depth,
        loops: loops.map((loop, index) => {
          if (!Array.isArray(loop) || loop.length < 3) throw Error('Đường bao hoa văn chưa kín.');
          const points = loop.map(point => {
            if (!Array.isArray(point) || point.length !== 2 ||
                !point.every(Number.isFinite) || point[0] < -tolerance || point[1] < -tolerance ||
                point[0] > width + tolerance || point[1] > height + tolerance) {
              throw Error('Đường bao hoa văn vượt khỏi vùng.');
            }
            return [x + point[0], y + point[1]];
          });
          const area = ringArea(points);
          if (Math.abs(area) < 1e-8) throw Error('Đường bao hoa văn bị suy biến.');
          if ((area > 0) !== (index === 0)) points.reverse();
          return points;
        })
      });
    }
  }

  function flatArt(zone) {
    const { layers } = zone;
    if (!layers) return false;
    const keys = Object.keys(layers);
    if (keys.some(key => key !== 'insert')) return true;
    const insert = layers.insert;
    return !!insert && [insert, ...(insert.extras || [])].some(item => item.settings.mode !== 'raised');
  }

  function raisedDepths(zone) {
    const insert = zone.layers?.insert;
    if (!insert) return [];
    return [insert, ...(insert.extras || [])].map(item => item.settings)
      .filter(settings => settings.mode === 'raised').map(settings => settings.depth ?? 5);
  }

  function build(frames) {
    if (!Array.isArray(frames) || frames.length < 1 || frames.length > 4) {
      throw Error('Chọn từ 1 đến 4 khung.');
    }
    const areas = frames.map(validateFrame);
    const joinFrames = !!frames[0].joinFrames;
    const joinArt = !!frames[0].joinArt;
    if ((joinFrames && frames.length === 1) ||
        frames.some(frame => !!frame.joinFrames !== joinFrames || !!frame.joinArt !== joinArt)) {
      throw Error('Tùy chọn nối giữa các khung không đồng nhất.');
    }

    const contours = [];
    let nextJoined = 0;
    let offset = 0;
    frames.forEach((frame, index) => {
      const joined = frame._joined;
      const needsJoin = joinFrames ? index === nextJoined : joinArt && frame.zones.some(flatArt);
      if (needsJoin) {
        const count = joined?.count;
        if (!Number.isInteger(count) || count < 1 ||
            count > (joinFrames ? frames.length - index : 1)) {
          throw Error('Thiếu đường bao nối khung.');
        }
        const run = frames.slice(index, index + count);
        if (run.some(item => item.depth !== frame.depth)) throw Error('Sai độ dày phần nối.');
        const runWidth = run.reduce((total, item) => total + item.width, 0);
        const runHeight = Math.max(...run.map(item => item.height));
        append(contours, joined.solids, [offset, 0, runWidth, runHeight], 0, [frame.depth]);
        nextJoined = index + count;
      } else if (joined) {
        throw Error('Đường bao nối khung bị trùng.');
      }
      if (!joinFrames && !joined) {
        const base = body(frame, areas[index]);
        if (base.length) append(contours, base, [offset, 0, frame.width, frame.height], 0, [frame.depth]);
      }
      frame.zones.forEach((zone, zoneIndex) => {
        const [x, y, w, h] = areas[index][zoneIndex];
        const area = [x + offset, y, w, h];
        if (zone.art) throw Error('Hãy chọn lại hoa văn này từ thư viện.');
        if ((flatArt(zone) && !joinArt) || zone._solids) {
          append(contours, zone._solids, area, 0, [frame.depth]);
        }
        const heights = raisedDepths(zone);
        if (heights.length || zone._raised) {
          append(contours, zone._raised, area, frame.depth, heights);
        }
      });
      offset += frame.width;
    });
    if (!contours.length) throw Error('Khung chưa có vật liệu hoặc hoa văn để tạo.');
    const points = contours.reduce((total, contour) =>
      total + contour.loops.reduce((n, loop) => n + loop.length, 0), 0);
    if (contours.length > 1024 || points > 35000) {
      throw Error('Cụm khung có quá nhiều đường bao. Hãy tăng cỡ mẫu hoặc bớt chi tiết.');
    }

    const config = {
      editor,
      frames: cleanFrames(frames),
      plane: 'xz',
      material: '#b07c4b',
      thickness: Math.max(...frames.map(frame => frame.depth))
    };
    return { contours, config, name, width: offset, height: Math.max(...frames.map(frame => frame.height)) };
  }

  root.LofiKdvGeometry = { openings, cleanFrames, build };
})(window);
