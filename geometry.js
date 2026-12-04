const RotationGeometry = (() => {
  const models = typeof module !== 'undefined' ? require('./johnson-models.js') : JohnsonModels;
  const slots = 24;
  const step = 2 * Math.PI / slots;
  const tolerance = 1e-7;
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

  function position(radius, tick, height) {
    const radians = tick * step;
    return [Math.sin(radians) * radius, height, -Math.cos(radians) * radius];
  }

  function pointsMatch(points, target, shift) {
    if (points.length !== target.length) return false;
    return target.every(vertex => points.some(point => {
      if (Math.abs(point.radius - vertex.radius) >= tolerance) return false;
      const difference = wrap(point.tick + shift - vertex.tick);
      return point.radius < tolerance || Math.min(difference, slots - difference) < tolerance;
    }));
  }

  function matchingShifts(points, target) {
    return Array.from({ length: slots }, (_, shift) => shift)
      .filter(shift => pointsMatch(points, target, shift));
  }

  function toQuestion(model) {
    const groups = new Map();
    for (const [index, [, y]] of model.vertices.entries()) {
      if (!groups.has(y)) groups.set(y, []);
      groups.get(y).push(index);
    }
    const sortedGroups = [...groups].sort(([a], [b]) => b - a);
    const order = sortedGroups.flatMap(([, indices]) => indices);
    const remap = new Map(order.map((index, next) => [index, next]));
    const vertices = order.map(index => model.vertices[index]);
    const faces = model.faces.map(face => face.map(index => remap.get(index)));
    const edges = new Map();
    for (const face of faces) {
      for (const [index, start] of face.entries()) {
        const end = face[(index + 1) % face.length];
        const pair = [start, end].sort((a, b) => a - b);
        edges.set(pair.join(','), pair);
      }
    }
    const layers = sortedGroups.map(([y, indices]) => ({
      y,
      target: indices.map(index => {
        const [x, , z] = model.vertices[index];
        return { radius: Math.hypot(x, z), tick: wrap(Math.atan2(x, -z) / step) };
      }),
    }));
    return { id: model.id, name: model.name, source: model.source, layers, vertices, faces, edges: [...edges.values()] };
  }

  function buildSet() {
    const random = makeRandom(20261204);
    const questions = models.map(toQuestion);
    const targets = questions.flatMap(question => question.layers.map(layer => layer.target));
    const patterns = [...targets];

    // Keep the point counts and move one mark to make a plausible distractor.
    for (const source of targets) {
      let distractor;
      for (let attempt = 0; attempt < 500; attempt++) {
        const moved = random(source.length);
        const direction = random(2) ? 1 : -1;
        const points = source.map((point, index) => {
          if (index !== moved) return point;
          if (attempt % 2 === 0 && source.length > 1 && point.radius > 0.1) {
            return { ...point, tick: wrap(point.tick + direction * (0.75 + random(7) / 4)) };
          }
          const difference = direction * (0.07 + random(10) / 100);
          const radius = point.radius + difference;
          return { ...point, radius: radius > 0.08 && radius < 0.98 ? radius : point.radius - difference };
        });
        const anchor = points[moved];
        if (points.some((point, index) => index !== moved && pointsMatch([point], [anchor], 0))) continue;
        if (patterns.some(pattern => matchingShifts(pattern, points).length > 0)) continue;
        distractor = points;
        break;
      }
      if (!distractor) throw new Error('未生成可区分的干扰圆盘');
      patterns.push(distractor);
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
        if (candidates.length !== 1) throw new Error(`${puzzle.id} 的目标层没有唯一匹配`);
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
      pointsMatch(points, target, shift));
    const vertices = placed.flatMap(({ y, points, target, shift }) => {
      const turned = points.map(point => position(point.radius, wrap(point.tick + shift), y));
      return nearestOrder(turned, target.map(point => position(point.radius, point.tick, y)));
    });
    return { status: correct ? 'correct' : 'mismatch', vertices };
  }

  return { slots, step, position, wrap, buildSet, matchingShifts, evaluate };
})();

if (typeof module !== 'undefined') module.exports = RotationGeometry;
