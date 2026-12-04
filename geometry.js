const RotationGeometry = (() => {
  const slots = 24;
  const radii = [0.49, 0.72, 0.95];
  const step = 2 * Math.PI / slots;
  const layerProfiles = [
    [[1, 1], [2, 2, 2], [2, 2, 2], [2, 2, 2], [1, 1]],
    [[1, 1, 1], [2, 2, 2], [2, 2], [2, 2, 2], [1, 1, 1]],
    [[1, 2], [2, 2, 2, 2], [2, 2, 2], [2, 2, 2, 2], [1, 2]],
    [[0, 1, 1], [1, 2], [2, 2, 2, 2], [1, 2], [0, 1, 1]],
    [[1, 1, 1], [2, 2, 2, 2], [2, 2, 2, 2], [2, 2, 2], [0, 1]],
  ];
  const wrap = (tick) => (tick % slots + slots) % slots;

  function makeRandom(seed) {
    let state = seed >>> 0;
    return (max) => {
      state = (state + 0x6d2b79f5) >>> 0;
      let value = Math.imul(state ^ state >>> 15, state | 1);
      value ^= value + Math.imul(value ^ value >>> 7, value | 61);
      return ((value ^ value >>> 14) >>> 0) % max;
    };
  }

  function position(ring, tick, height) {
    const radians = tick * step;
    return [Math.sin(radians) * radii[ring], height, -Math.cos(radians) * radii[ring]];
  }

  function pointSetKey(points, shift) {
    return points.map(({ ring, tick }) => ring * slots + wrap(tick + shift))
      .sort((a, b) => a - b).join(',');
  }

  function matchingShifts(points, target) {
    if (points.length !== target.length) return [];
    const key = pointSetKey(target, 0);
    return Array.from({ length: slots }, (_, shift) => shift)
      .filter(shift => pointSetKey(points, shift) === key);
  }

  function rotationKey(points) {
    return Array.from({ length: slots }, (_, shift) => pointSetKey(points, shift))
      .reduce((smallest, current) => current < smallest ? current : smallest);
  }

  function convexEdges(vertices) {
    const epsilon = 1e-7;
    const subtract = (a, b) => a.map((value, index) => value - b[index]);
    const dot = (a, b) => a.reduce((total, value, index) => total + value * b[index], 0);
    const cross = (a, b) => [
      a[1] * b[2] - a[2] * b[1],
      a[2] * b[0] - a[0] * b[2],
      a[0] * b[1] - a[1] * b[0],
    ];
    const faces = new Map();
    for (let a = 0; a < vertices.length - 2; a++) {
      for (let b = a + 1; b < vertices.length - 1; b++) {
        for (let c = b + 1; c < vertices.length; c++) {
          const normal = cross(subtract(vertices[b], vertices[a]), subtract(vertices[c], vertices[a]));
          if (Math.hypot(...normal) < epsilon) continue;
          const distances = vertices.map(vertex => dot(normal, subtract(vertex, vertices[a])));
          if (distances.some(value => value > epsilon) && distances.some(value => value < -epsilon)) continue;
          const face = distances.flatMap((value, index) => Math.abs(value) < epsilon ? [index] : []);
          faces.set(face.join(','), face);
        }
      }
    }

    // Two different supporting faces meet at each hull edge.
    const planes = Array.from(faces.values());
    const edges = new Map();
    for (let a = 0; a < planes.length - 1; a++) {
      for (let b = a + 1; b < planes.length; b++) {
        const shared = planes[a].filter(vertex => planes[b].includes(vertex));
        if (shared.length < 2) continue;
        let ends = [];
        let length = 0;
        for (const first of shared) {
          for (const second of shared) {
            const distance = Math.hypot(...subtract(vertices[first], vertices[second]));
            if (distance > length) {
              ends = [first, second].sort((first, second) => first - second);
              length = distance;
            }
          }
        }
        edges.set(ends.join(','), ends);
      }
    }
    return Array.from(edges.values());
  }

  function buildSet() {
    const random = makeRandom(20261204);
    const reserved = new Set();
    const patterns = [];

    function unseenPattern(rings, taken) {
      for (let attempt = 0; attempt < 500; attempt++) {
        const base = random(slots);
        const points = rings.map((ring, index) => ({
          ring, tick: wrap(base + Math.round(index * slots / rings.length) + random(9) - 4),
        }));
        if (new Set(points.map(point => point.tick)).size !== points.length) continue;
        const key = rotationKey(points);
        if (!taken.has(key) && matchingShifts(points, points).length === 1) return { points, key };
      }
      throw new Error('无法安排一片独立可辨的圆盘');
    }

    function buildQuestion(profile) {
      for (let attempt = 0; attempt < 250; attempt++) {
        const taken = new Set(reserved);
        const generated = profile.map(rings => {
          const pattern = unseenPattern(rings, taken);
          taken.add(pattern.key);
          return pattern;
        });
        const layers = generated.map((pattern, index) => ({ target: pattern.points, y: (2 - index) * 0.56 }));
        const vertices = layers.flatMap(layer => layer.target.map(point => position(point.ring, point.tick, layer.y)));
        const edges = convexEdges(vertices);
        if (new Set(edges.flat()).size !== vertices.length) continue;
        for (const { key, points } of generated) {
          reserved.add(key);
          patterns.push(points);
        }
        return { layers, vertices, edges };
      }
      throw new Error('无法安排全部点都露出的目标轮廓');
    }

    const questions = layerProfiles.map(buildQuestion);
    const sourcePatterns = [...patterns];

    // Similar distractors differ from their source by just one point. None is an equivalent rotation.
    for (const source of sourcePatterns.slice(0, 50 - sourcePatterns.length)) {
      let distractor;
      for (let attempt = 0; attempt < 500; attempt++) {
        const moved = random(source.length);
        const delta = (1 + random(5)) * (random(2) ? 1 : -1);
        const points = source.map((point, index) =>
          index === moved ? { ...point, tick: wrap(point.tick + delta) } : point);
        if (new Set(points.map(point => point.tick)).size !== points.length) continue;
        const key = rotationKey(points);
        if (reserved.has(key) || matchingShifts(points, points).length !== 1) continue;
        distractor = { points, key };
        break;
      }
      const { points, key } = distractor ?? unseenPattern(source.map(point => point.ring), reserved);
      reserved.add(key);
      patterns.push(points);
    }

    const pool = patterns.map(points => {
      const shift = 1 + random(slots - 1);
      return points.map(point => ({ ...point, tick: wrap(point.tick - shift) }));
    });
    for (let index = pool.length - 1; index > 0; index--) {
      const next = random(index + 1);
      [pool[index], pool[next]] = [pool[next], pool[index]];
    }
    const discs = pool.map((points, index) => ({ id: index + 1, points }));
    for (const puzzle of questions) {
      puzzle.solution = puzzle.layers.map(({ target }) => {
        const candidates = discs.flatMap(disc =>
          matchingShifts(disc.points, target).map(shift => ({ discId: disc.id, shift })));
        if (candidates.length !== 1) throw new Error('目标层没有唯一匹配');
        return candidates[0];
      });
    }
    return { discs, questions };
  }

  function nearestOrder(points, target) {
    let best = { cost: Infinity, points: [] };

    function visit(remaining, ordered, cost) {
      if (cost >= best.cost) return;
      if (remaining.length === 0) {
        best = { cost, points: ordered };
        return;
      }
      const goal = target[ordered.length];
      for (const [index, point] of remaining.entries()) {
        const distance = point.reduce((sum, axis, dim) => sum + (axis - goal[dim]) ** 2, 0);
        visit(remaining.filter((_, i) => i !== index), [...ordered, point], cost + distance);
      }
    }

    visit(points, [], 0);
    return best.points;
  }

  function evaluate(puzzle, discs, placements) {
    const ids = new Set();
    const placed = puzzle.layers.map(({ y, target }, index) => {
      const placement = placements[index];
      const disc = discs.find(candidate => candidate.id === placement?.discId);
      if (!disc || ids.has(disc.id) || !Number.isInteger(placement.shift)) return null;
      ids.add(disc.id);
      return { y, target, points: disc.points, shift: placement.shift };
    });
    if (placed.some(layer => !layer)) return { status: 'incomplete' };
    if (placed.some(({ points, target }) => points.length !== target.length)) return { status: 'count' };

    const correct = placed.every(({ points, target, shift }) =>
      pointSetKey(points, shift) === pointSetKey(target, 0));
    const vertices = placed.flatMap(({ y, points, target, shift }) => {
      const turned = points.map(point => position(point.ring, wrap(point.tick + shift), y));
      return nearestOrder(turned, target.map(point => position(point.ring, point.tick, y)));
    });
    return { status: correct ? 'correct' : 'mismatch', vertices };
  }

  return { slots, radii, step, position, wrap, buildSet, matchingShifts, evaluate };
})();

if (typeof module !== 'undefined') module.exports = RotationGeometry;
