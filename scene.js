class RotationScene {
  constructor(canvas, kind) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d');
    this.kind = kind;
  }

  draw({ puzzle, camera, scope, placements, discs, activeLayer, preview, arrivals, connectionProgress = 1 }) {
    const { canvas, ctx } = this;
    const width = canvas.clientWidth;
    const height = canvas.clientHeight;
    if (width === 0 || height === 0) return;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const pixelWidth = Math.round(width * dpr);
    const pixelHeight = Math.round(height * dpr);
    if (canvas.width !== pixelWidth || canvas.height !== pixelHeight) {
      canvas.width = pixelWidth;
      canvas.height = pixelHeight;
    }
    ctx.setTransform(pixelWidth / width, 0, 0, pixelHeight / height, 0, 0);
    ctx.clearRect(0, 0, width, height);
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';

    const target = this.kind === 'target';
    const narrow = width < 235;
    const top = camera.mode === 'top';
    const focusY = scope === null ? 0 : puzzle.layers[scope].y;
    const verticalSpan = puzzle.layers[0].y - puzzle.layers.at(-1).y;
    const renderedHeight = scope === null ? verticalSpan * Math.cos(camera.el) + 2.1 * Math.sin(camera.el) + 0.31 : 2.29;
    const scale = Math.min(width * (narrow ? 0.345 : 0.379),
      (height - (narrow ? 54 : 71)) / renderedHeight);
    const originX = width / 2 + (narrow ? 4 : 9);
    const originY = height / 2 + (top ? 14 : 13);
    const sinAz = Math.sin(camera.az);
    const cosAz = Math.cos(camera.az);
    const sinEl = Math.sin(camera.el);
    const cosEl = Math.cos(camera.el);
    const project = ([x, y, z]) => {
      const depth = x * sinAz + z * cosAz;
      return {
        x: originX + (x * cosAz - z * sinAz) * scale,
        y: originY + (depth * sinEl - (y - focusY) * cosEl) * scale,
        depth: depth * cosEl + (y - focusY) * sinEl,
      };
    };
    const at = (radius, tick, y) => {
      const theta = tick * RotationGeometry.step;
      return project([radius * Math.sin(theta), y, -radius * Math.cos(theta)]);
    };
    const line = (start, end, color, thickness = 1) => {
      ctx.beginPath();
      ctx.moveTo(start.x, start.y);
      ctx.lineTo(end.x, end.y);
      ctx.strokeStyle = color;
      ctx.lineWidth = thickness;
      ctx.stroke();
    };
    const ellipse = (center, radius, color, fill = null, thickness = 1) => {
      ctx.beginPath();
      ctx.ellipse(center.x, center.y, radius * scale, Math.max(0.6, radius * scale * sinEl), 0, 0, Math.PI * 2);
      if (fill) {
        ctx.fillStyle = fill;
        ctx.fill();
      }
      ctx.strokeStyle = color;
      ctx.lineWidth = thickness;
      ctx.stroke();
    };
    const dot = (center, radius, color, outline = null) => {
      ctx.beginPath();
      ctx.arc(center.x, center.y, radius, 0, Math.PI * 2);
      ctx.fillStyle = color;
      ctx.fill();
      if (outline) {
        ctx.strokeStyle = outline;
        ctx.lineWidth = 1;
        ctx.stroke();
      }
    };

    if (!target && scope === null) {
      const lastY = puzzle.layers.at(-1).y;
      const base = project([0, lastY - 0.23, 0]);
      ellipse(base, 0.94, '#284556', '#132734', 1.4);
      ctx.setLineDash([3, 5]);
      line(project([0, puzzle.layers[0].y + 0.22, 0]), base, '#92bfd35c');
      ctx.setLineDash([]);
    }

    const layerIndices = scope === null ? puzzle.layers.map((_, index) => index) : [scope];
    const loosePoints = [];
    for (const index of [...layerIndices].reverse()) {
      const { y } = puzzle.layers[index];
      const center = project([0, y, 0]);
      const active = index === activeLayer;
      const placement = placements[index];
      if (!target && placement) {
        ctx.save();
        ctx.globalAlpha = arrivals[index];
        const glass = ctx.createLinearGradient(center.x - scale, center.y, center.x + scale, center.y + scale * 0.15);
        glass.addColorStop(0, '#47768b20');
        glass.addColorStop(0.5, '#80b8d332');
        glass.addColorStop(1, '#41728b27');
        ellipse(center, 1.04, active ? '#8ceddfbc' : '#86bfdda0', glass, active ? 1.7 : 1.25);
        ellipse({ x: center.x, y: center.y + 2.5 }, 1.04, '#73afcf42', null, 0.85);
        ctx.restore();
        for (const point of discs[placement.discId - 1].points) {
          loosePoints.push({
            point: at(point.radius, point.tick + placement.shift, y),
            active, opacity: arrivals[index],
          });
        }
      } else if (!target || scope !== null) {
        ctx.setLineDash([3, 5]);
        ellipse(center, 1.04, active ? '#72a6ad76' : '#65899b53');
        ctx.setLineDash([]);
      }
      if (scope === null) {
        const x = Math.max(10, originX - scale * 1.24);
        ctx.font = `600 ${narrow ? 9 : 10}px ui-monospace, monospace`;
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillStyle = active ? '#94f1e7' : '#87a0ad';
        ctx.fillText(`L${index + 1}`, x, center.y);
        if (target && active) line({ x: x + 12, y: center.y }, { x: x + 23, y: center.y }, '#73a1a257');
      }
      if (top) {
        // The orientation mark is fixed outside the disk, even as the disk turns.
        const start = at(1.10, 0, y);
        const end = at(1.20, 0, y);
        line(start, end, '#ffba85', 1.6);
      }
    }

    if (target || preview?.vertices) {
      const positions = (target ? puzzle.vertices : preview.vertices).map(project);
      const vertexLayers = puzzle.layers.flatMap((layer, index) => Array(layer.target.length).fill(index));
      const selected = (index) => scope === null || vertexLayers[index] === scope;
      const progress = target ? 1 : connectionProgress;
      const strokeEnd = 0.84;
      const canFill = target || preview.status === 'correct';
      const cool = canFill || progress < 1;
      const bright = cool ? '#9cf9e9' : '#ffbd8e';
      const dim = cool ? '#76c6bd70' : '#d7a279ac';
      const frontEdges = new Set();
      const frontVertices = new Set();
      if (scope === null && canFill) {
        const faces = puzzle.faces.map(indices => {
          const outline = indices.map(index => positions[index]);
          const signedArea = outline.reduce((total, point, index) => {
            const next = outline[(index + 1) % outline.length];
            return total + point.x * next.y - next.x * point.y;
          }, 0);
          const depth = outline.reduce((total, point) => total + point.depth, 0) / outline.length;
          return { indices, outline, signedArea, depth };
        }).filter(face => face.signedArea < -0.1).sort((a, b) => a.depth - b.depth);
        const faceOpacity = Math.max(0, (progress - strokeEnd) / (1 - strokeEnd));
        ctx.globalAlpha = faceOpacity;
        for (const { indices, outline, depth } of faces) {
          if (faceOpacity > 0) {
            ctx.beginPath();
            ctx.moveTo(outline[0].x, outline[0].y);
            for (const point of outline.slice(1)) ctx.lineTo(point.x, point.y);
            ctx.closePath();
            ctx.fillStyle = depth > 0.3 ? '#3eafa43e' : '#45869634';
            ctx.fill();
          }
          for (const [index, a] of indices.entries()) {
            const b = indices[(index + 1) % indices.length];
            frontVertices.add(a);
            frontEdges.add([Math.min(a, b), Math.max(a, b)].join(','));
          }
        }
        ctx.globalAlpha = 1;
      }
      const edges = puzzle.edges.map(([a, b]) => ({ a, b, depth: (positions[a].depth + positions[b].depth) / 2, amount: 1 }));
      if (progress < strokeEnd) {
        // Start with the upper vertices. Each batch remains drawn while the next grows.
        const batchSize = 3;
        const leadIn = 0.045;
        const growTime = 0.2;
        const batches = Math.ceil(edges.length / batchSize);
        const spacing = (strokeEnd - leadIn - growTime) / Math.max(1, batches - 1);
        const level = ({ a, b }) => vertexLayers[a] + vertexLayers[b];
        edges.sort((first, second) => level(first) - level(second) || first.a - second.a || first.b - second.b);
        for (const [index, edge] of edges.entries()) {
          const start = leadIn + Math.floor(index / batchSize) * spacing;
          const fraction = Math.min(1, Math.max(0, (progress - start) / growTime));
          edge.amount = fraction * fraction * (3 - 2 * fraction);
        }
      }
      edges.sort((a, b) => a.depth - b.depth);
      for (const { a, b, depth, amount } of edges) {
        if (amount === 0 || !selected(a) || !selected(b)) continue;
        const rear = !top && (frontEdges.size ? !frontEdges.has(`${a},${b}`) : depth < 0);
        if (rear) ctx.setLineDash([3, 3]);
        const start = positions[a];
        const finish = positions[b];
        const end = amount === 1 ? finish : {
          x: start.x + (finish.x - start.x) * amount,
          y: start.y + (finish.y - start.y) * amount,
        };
        line(start, end, rear ? dim : bright, rear ? 0.8 : 1.75);
        ctx.setLineDash([]);
      }
      for (const [index, point] of positions.entries()) {
        if (!selected(index)) continue;
        const rear = frontVertices.size > 0 && !frontVertices.has(index);
        dot(point, rear ? 2.6 : narrow ? 3 : 3.8, rear ? dim : bright,
          rear ? null : cool ? '#d7fff8' : '#ffe3c8');
      }
    } else if (!target) {
      loosePoints.sort((a, b) => a.point.depth - b.point.depth);
      for (const { point, active, opacity } of loosePoints) {
        ctx.globalAlpha = opacity;
        dot(point, narrow ? 3 : 3.8, active ? '#94f1e7' : '#aed3fb', '#152a3d');
      }
      ctx.globalAlpha = 1;
    }
  }
}
