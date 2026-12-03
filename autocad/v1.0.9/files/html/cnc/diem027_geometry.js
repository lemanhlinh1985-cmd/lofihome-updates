(function (root) {
  'use strict';

  const defaultStroke = 19;
  const minStroke = 12;
  const maxStroke = 25;
  const flatness = .01;

  function bezier([a, b, c, d], t) {
    const s = 1 - t;
    return a.map((v, i) => s ** 3 * v + 3 * s * s * t * b[i] + 3 * s * t * t * c[i] + t ** 3 * d[i]);
  }

  function shifted(controls, width) {
    const [a, b, c, d] = controls;
    return function (t) {
      const s = 1 - t;
      const [dx, dy] = a.map((v, i) => s * s * (b[i] - v) + 2 * s * t * (c[i] - b[i]) + t * t * (d[i] - c[i]));
      const ratio = width / Math.hypot(dx, dy);
      const [x, y] = bezier(controls, t);
      return [x - dy * ratio, y + dx * ratio];
    };
  }

  function spread(curve, t0, t1, a, b) {
    const [dx, dy] = [b[0] - a[0], b[1] - a[1]];
    const chord = Math.hypot(dx, dy);
    const span = t1 - t0;
    const deviation = [.25, .5, .75].map(fraction => {
      const [x, y] = curve(t0 + fraction * span);
      return Math.abs(dx * (y - a[1]) - dy * (x - a[0])) / chord;
    });
    if (Math.max(...deviation) <= flatness) return [b];
    const mid = t0 + span / 2;
    const p = curve(mid);
    return spread(curve, t0, mid, a, p).concat(spread(curve, mid, t1, p, b));
  }

  function sample(curve, start = 0, end = 1) {
    const a = curve(start), b = curve(end);
    return [a].concat(spread(curve, start, end, a, b));
  }

  function position(curve, coordinate, value) {
    let left = 0, right = 1;
    if (curve(left)[coordinate] >= value || curve(right)[coordinate] <= value) {
      throw Error('Khổ mẫu quá nhỏ so với bề rộng nét của Diềm 027.');
    }
    for (let i = 0; i < 36; i++) {
      const mid = (left + right) / 2;
      if (curve(mid)[coordinate] < value) left = mid;
      else right = mid;
    }
    return (left + right) / 2;
  }

  function section(curve, axis, low, high) {
    const points = sample(curve, position(curve, axis, low), position(curve, axis, high));
    points[0][axis] = low;
    points[points.length - 1][axis] = high;
    return points;
  }

  function rectangularHole(left, bottom, right, top) {
    if (right - left < 2 || top - bottom < 2) throw Error('Bề rộng nét làm rãnh của Diềm 027 quá hẹp.');
    return [[left, bottom], [left, top], [right, top], [right, bottom]];
  }

  function build(width, height, stroke = defaultStroke) {
    if (![width, height, stroke].every(Number.isFinite) || stroke < minStroke || stroke > maxStroke) {
      throw Error('Bề rộng nét Diềm 027 phải từ 12 đến 25 mm.');
    }
    if (Math.min(width, height) < 10 * stroke) {
      throw Error('Tăng khổ mẫu hoặc giảm bề rộng nét của Diềm 027.');
    }
    const X = v => v * width / 300;
    const Y = v => v * height / 300;
    const point = (x, y) => [X(x), Y(y)];
    const half = stroke / 2;
    const leftOfStem = X(48.5) - half, rightOfStem = X(48.5) + half;
    const leftOfCentre = X(85.5) - half, rightOfCentre = X(85.5) + half;
    const topBand = height - stroke;
    const [lowA, highA] = [Y(250.5) - half, Y(250.5) + half];
    const [lowB, highB] = [Y(214.5) - half, Y(214.5) + half];

    const diagonalA = [[leftOfStem, Y(67.3)], point(61.3, 94.0), point(88.9, 129.4), point(99.8, 157.6)];
    const diagonalB = [point(145.2, 198), point(176, 217.1), point(200.3, 234.7), [X(227.75), highA]];
    const lowerOutside = sample(t => bezier(diagonalA, t));
    const upperOutside = sample(t => bezier(diagonalB, t));
    const arc = (...points) => sample(t => bezier(points.map(([x, y]) => point(x, y)), t)).slice(1);

    const outer = [
      [0, 0], [stroke, 0], [stroke, lowB], [leftOfStem, lowB], ...lowerOutside,
      ...arc([99.8, 157.6], [112, 154.7], [131.2, 152.7], [143.1, 154.6]),
      ...arc([143.1, 154.6], [148, 155.4], [149.5, 157.4], [149.5, 163.2]),
      ...arc([149.5, 163.2], [149.5, 174.8], [147.7, 189.8], [145.2, 198]),
      ...upperOutside.slice(1),
      [rightOfCentre, highA], [rightOfCentre, topBand], [width, topBand], [width, height],
      [leftOfCentre, height], [leftOfCentre, highA], [rightOfStem, highA], [rightOfStem, height],
      [0, height], [0, lowA], [leftOfStem, lowA], [leftOfStem, highB], [0, highB]
    ];
    const topOpening = section(shifted(diagonalB, stroke), 1, highB, lowA).reverse();
    const bottomOpening = section(shifted(diagonalA, stroke), 0, rightOfStem, leftOfCentre).reverse();
    const leaf = ([x, y]) => [rightOfCentre + X(x), lowB + Y(y)];
    const leafArc = (...points) => sample(t => bezier(points.map(leaf), t)).slice(1);
    const holes = [
      rectangularHole(stroke, highA, leftOfStem, topBand),
      rectangularHole(rightOfStem, highB, leftOfCentre, lowA),
      [[rightOfCentre, highB], [rightOfCentre, lowA], ...topOpening],
      [[rightOfStem, lowB], [leftOfCentre, lowB], ...bottomOpening],
      [leaf([0, -9]), leaf([0, 0]),
        ...leafArc([0, 0], [2, 0], [8.2, 0], [11.1, 0]),
        ...leafArc([11.1, 0], [15.75, -3.2], [19.45, -10.65], [19.6, -19.25]),
        ...leafArc([19.6, -19.25], [12.5, -19.1], [1.25, -15.4], [0, -9]).slice(0, -1)]
    ];

    const lo = topOpening[topOpening.length - 1][0];
    const hi = bottomOpening[0][1];
    if (lo - rightOfCentre < 2 || lowB - hi < 2) {
      throw Error('Bề rộng nét làm mất lỗ thoáng của Diềm 027.');
    }
    function round(ring) {
      return ring.map(point => point.map(v => Math.round(v * 1e6) / 1e6));
    }
    return {width, height, parts: [{outer: round(outer), holes: holes.map(round)}]};
  }

  const api = {build, defaultStroke, minStroke, maxStroke};
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.LofiDiem027 = api;
})(typeof window === 'object' ? window : globalThis);
