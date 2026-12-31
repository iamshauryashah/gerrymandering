import { measureDistrictShapes } from '../district-compactness.js';
import { sampleRegionGrid } from '../geometry.js';

function bounds(rings) {
  const points = rings.flat();
  return [
    Math.min(...points.map(p => p[0])), Math.min(...points.map(p => p[1])),
    Math.max(...points.map(p => p[0])), Math.max(...points.map(p => p[1])),
  ];
}

export function makeHousePlanShapes(code, data, plan, frame, originals) {
  const [left, top, right, bottom] = bounds(data.outline);
  const [x1, y1, x2, y2] = frame;
  // Both maps use the same underlying projection for each playable state.
  // Match the outer bounds, then clip to the national map's coastline.
  const point = ([x, y]) => [
    x1 + (x - left) * (x2 - x1) / (right - left),
    y1 + (y - top) * (y2 - y1) / (bottom - top),
  ];
  const groups = Array.from({ length: data.districtCount }, () => []);
  const precincts = data.regions.map((region, i) => ({ id: i, rings: region[5] }));
  precincts.forEach((p, i) => groups[plan.assignments[i] - 1].push(...p.rings.map(ring => ring.map(point))));
  const grid = sampleRegionGrid(precincts.map(p => p.rings), 2);
  const scores = new Map(measureDistrictShapes({ grid, precincts, assignments: plan.assignments, districtCount: data.districtCount })
    .map(shape => [shape.number, Math.round(shape.score * 10) / 10]));
  const clip = new Path2D();
  for (const original of originals) clip.addPath(original.shape);

  const districts = groups.map((rings, i) => {
    const shape = new Path2D();
    const border = new Path2D();
    const edges = new Map();
    for (const ring of rings) {
      shape.moveTo(...ring[0]);
      ring.forEach((start, j) => {
        const end = ring[(j + 1) % ring.length];
        if (j) shape.lineTo(...start);
        const a = start.join(',');
        const b = end.join(',');
        const key = a < b ? `${a}|${b}` : `${b}|${a}`;
        if (edges.has(key)) edges.delete(key);
        else edges.set(key, [start, end]);
      });
      shape.closePath();
    }
    for (const [start, end] of edges.values()) {
      border.moveTo(...start);
      border.lineTo(...end);
    }
    const number = i + 1;
    return { code, number, key: `${code}-${number}`, shape, border, clip,
      bounds: bounds(rings), score: scores.get(number), custom: true };
  });
  return { districts, clip, frame };
}
