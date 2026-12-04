(() => {
  const geo = RotationGeometry;
  const { discs, questions } = geo.buildSet();
  const ui = Object.fromEntries([
    'questions', 'views', 'roundState', 'roundCode', 'roundDetails', 'shapeName', 'shapeDetails', 'assemblyMode',
    'timer', 'nextButton', 'scopeButton', 'tray', 'filledCount', 'angle', 'turnLeft', 'turnRight',
    'returnDisk', 'feedback', 'submitButton', 'demoPlay', 'resetButton', 'discGrid', 'pickLayer',
    'demoToolbar', 'demoStep', 'demoNarration', 'demoProgress', 'rulesButton', 'rules', 'closeRules',
  ].map(id => [id, document.getElementById(id)]));
  const canvases = [document.getElementById('target'), document.getElementById('assembly')];
  const scenes = [new RotationScene(canvases[0], 'target'), new RotationScene(canvases[1], 'assembly')];
  const DEFAULT_CAMERA = { mode: 'orbit', az: -0.38, el: 0.33 };
  const TOP_CAMERA = { mode: 'top', az: 0, el: Math.PI / 2 };
  const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)');
  const layerName = (layer) => `第 ${layer + 1} 层`;
  const discName = (number) => String(number).padStart(2, '0');
  const degrees = (shift) => `${Math.round(shift * 15)}°`;
  const clamp = (value) => Math.max(0, Math.min(1, value));
  const ease = (value) => value * value * (3 - 2 * value);

  let question = 0;
  let puzzle;
  let placements;
  let arrivals;
  let selectedLayer;
  let wholeView;
  let camera;
  let started;
  let finished;
  let preview;
  let connectionProgress;
  let connecting;
  let demo;
  let animation = 0;
  let drag = null;

  function button(label, key, value, className = '') {
    const control = document.createElement('button');
    control.type = 'button';
    control.textContent = label;
    control.dataset[key] = value;
    control.className = className;
    control.setAttribute('aria-pressed', 'false');
    return control;
  }

  function textSpan(className, label = '') {
    const span = document.createElement('span');
    span.className = className;
    span.textContent = label;
    return span;
  }

  ui.questions.append(textSpan('question-label', '异形体'));
  for (const index of questions.keys()) {
    const option = button(discName(index + 1), 'question', index);
    option.setAttribute('aria-label', `第 ${index + 1} 题`);
    ui.questions.append(option);
  }

  for (let shift = 0; shift < geo.slots; shift++) ui.angle.append(new Option(degrees(shift), shift));
  for (const index of questions[0].layers.keys()) {
    const slot = button('', 'layer', index, 'slot');
    slot.append(textSpan('slot-title', layerName(index)), textSpan('slot-content'));
    ui.tray.append(slot);
    ui.pickLayer.append(new Option(layerName(index), index));
  }

  const cards = discs.map(({ id, points }) => {
    const card = button('', 'disc', id, 'disc-card');
    const face = textSpan('disc-face');
    face.setAttribute('aria-hidden', 'true');
    for (const point of points) {
      const dot = document.createElement('i');
      const [x, , z] = geo.position(point.radius, point.tick, 0);
      dot.style.left = `${50 + 46 * x}%`;
      dot.style.top = `${50 + 46 * z}%`;
      face.append(dot);
    }
    const caption = textSpan('disc-caption', discName(id));
    caption.append(textSpan('disc-layer'));
    card.append(face, caption);
    ui.discGrid.append(card);
    return card;
  });

  function updatePressed(container, key, active) {
    for (const control of container.querySelectorAll('button')) {
      control.setAttribute('aria-pressed', String(control.dataset[key] === String(active)));
    }
  }

  function updateTime() {
    const seconds = Math.max(0, Math.floor(((finished ?? performance.now()) - started) / 1000));
    const minutes = String(Math.floor(seconds / 60)).padStart(2, '0');
    ui.timer.textContent = `${minutes}:${String(seconds % 60).padStart(2, '0')}`;
  }

  function draw() {
    const scope = wholeView ? null : selectedLayer;
    for (const scene of scenes) scene.draw({
      puzzle, camera, scope, placements, discs, activeLayer: selectedLayer, preview, arrivals, connectionProgress,
    });
  }

  function updateObservation() {
    updatePressed(ui.views, 'view', camera.mode);
    ui.scopeButton.setAttribute('aria-pressed', String(!wholeView));
    ui.scopeButton.textContent = wholeView ? '仅看选中层' : '查看全部层';
    draw();
  }

  function setView(view) {
    if (view === 'top') {
      wholeView = false;
      camera = { ...TOP_CAMERA };
    } else if (view === 'front') {
      camera = { mode: 'front', az: 0, el: 0 };
    } else {
      camera = { ...DEFAULT_CAMERA };
    }
    updateObservation();
  }

  function showWhole() {
    wholeView = true;
    if (camera.mode === 'top') camera = { ...DEFAULT_CAMERA };
    updateObservation();
  }

  function isLocked() {
    return connecting || demo !== null || preview?.status === 'correct';
  }

  function updateTray() {
    updatePressed(ui.tray, 'layer', selectedLayer);
    for (const [index, slot] of Array.from(ui.tray.children).entries()) {
      const placement = placements[index];
      slot.dataset.filled = String(Boolean(placement));
      slot.lastElementChild.textContent = placement
        ? `${discName(placement.discId)} / ${degrees(placement.shift)}` : '空位';
      slot.setAttribute('aria-label', placement
        ? `${layerName(index)}，圆盘 ${discName(placement.discId)}，${degrees(placement.shift)}`
        : `${layerName(index)}，空位`);
    }
    const placement = placements[selectedLayer];
    ui.filledCount.textContent = `${placements.filter(Boolean).length} / ${puzzle.layers.length} 片`;
    ui.angle.value = String(geo.wrap(Math.round(placement?.shift ?? 0)));
  }

  function updateLibrary() {
    const used = new Map(placements.flatMap((placement, index) => placement ? [[placement.discId, index]] : []));
    const currentId = placements[selectedLayer]?.discId;
    for (const [index, card] of cards.entries()) {
      const id = index + 1;
      const layer = used.get(id);
      card.dataset.used = String(layer !== undefined);
      card.dataset.demo = String(demo?.step?.type === 'pick' && demo.step.discId === id);
      card.setAttribute('aria-pressed', String(currentId === id));
      card.setAttribute('aria-disabled', String(isLocked()));
      card.setAttribute('aria-label', `圆盘 ${discName(id)}${layer === undefined ? '' : `，已放入${layerName(layer)}`}`);
      card.lastElementChild.lastElementChild.textContent = layer === undefined ? '' : ` · L${layer + 1}`;
    }
  }

  function updateControls() {
    const locked = isLocked();
    const canTurn = !locked && Boolean(placements[selectedLayer]);
    ui.pickLayer.value = String(selectedLayer);
    ui.pickLayer.disabled = locked;
    for (const control of [ui.angle, ui.turnLeft, ui.turnRight, ui.returnDisk]) control.disabled = !canTurn;
    ui.submitButton.disabled = locked;
    ui.demoPlay.disabled = connecting;
  }

  function setFeedback(message = '', tone = '') {
    ui.feedback.textContent = message;
    ui.feedback.dataset.tone = tone;
  }

  function sync() {
    updateTray();
    updateLibrary();
    updateControls();
    draw();
  }

  function clearAssembly() {
    placements = puzzle.layers.map(() => null);
    arrivals = puzzle.layers.map(() => 1);
    preview = null;
    connecting = false;
    connectionProgress = 1;
    selectedLayer = 0;
    camera = { ...DEFAULT_CAMERA };
    wholeView = true;
  }

  function startRound() {
    if (animation) cancelAnimationFrame(animation);
    animation = 0;
    demo = null;
    drag = null;
    puzzle = questions[question];
    clearAssembly();
    started = performance.now();
    finished = null;
    ui.roundState.textContent = '挑战中';
    ui.roundCode.textContent = `Q-${discName(question + 1)}`;
    ui.roundDetails.textContent = `${puzzle.layers.length} 层 · ${puzzle.vertices.length} 个顶点`;
    ui.shapeName.textContent = `${puzzle.id} · ${puzzle.name}`;
    ui.shapeDetails.textContent = `${puzzle.vertices.length} 个顶点`;
    ui.assemblyMode.textContent = '待取盘';
    ui.nextButton.disabled = question === questions.length - 1;
    ui.demoToolbar.hidden = true;
    ui.demoPlay.textContent = '演示答案';
    ui.demoProgress.value = 0;
    ui.discGrid.scrollTop = 0;
    updatePressed(ui.questions, 'question', question);
    setFeedback('选中一个层位，再从候选区取盘。');
    updateTime();
    updateObservation();
    sync();
  }

  function selectLayer(index) {
    selectedLayer = index;
    sync();
  }

  function markEdited() {
    preview = null;
    ui.assemblyMode.textContent = placements.some(Boolean) ? '拼装中' : '待取盘';
    setFeedback();
    sync();
  }

  function placeDisk(discId) {
    if (isLocked()) return;
    const existingLayer = placements.findIndex(placement => placement?.discId === discId);
    if (existingLayer === selectedLayer) return;
    if (existingLayer === -1) {
      placements[selectedLayer] = { discId, shift: 0 };
    } else {
      [placements[selectedLayer], placements[existingLayer]] = [placements[existingLayer], placements[selectedLayer]];
    }
    markEdited();
  }

  function turn(shift) {
    if (isLocked() || !placements[selectedLayer]) return;
    placements[selectedLayer].shift = geo.wrap(shift);
    markEdited();
  }

  function connectionDuration() {
    return 3100 + Math.max(0, puzzle.edges.length - 24) * 30;
  }

  function finishConnection() {
    connecting = false;
    connectionProgress = 1;
    const correct = preview.status === 'correct';
    ui.roundState.textContent = correct ? '挑战完成' : '挑战中';
    ui.assemblyMode.textContent = correct ? '完全重合' : '试拼线框';
    setFeedback(correct ? '五层所有点与目标顶点完全重合。'
      : '连线后与目标有偏差，可换盘或继续旋转。', correct ? 'success' : 'error');
    sync();
  }

  function animateConnection() {
    if (preview.status === 'correct') {
      finished = performance.now();
      updateTime();
    }
    if (reducedMotion.matches) {
      showWhole();
      finishConnection();
      return;
    }
    connecting = true;
    connectionProgress = 0;
    ui.roundState.textContent = '核验中';
    ui.assemblyMode.textContent = '逐段连线';
    setFeedback('线条从顶点向外延伸，连完后核对结果。');
    showWhole();
    sync();

    const start = performance.now();
    const duration = connectionDuration();
    function frame(timestamp) {
      connectionProgress = clamp((timestamp - start) / duration);
      if (connectionProgress === 1) {
        animation = 0;
        finishConnection();
      } else {
        draw();
        animation = requestAnimationFrame(frame);
      }
    }
    animation = requestAnimationFrame(frame);
  }

  function submit() {
    if (isLocked()) return;
    preview = geo.evaluate(puzzle, discs, placements);
    if (preview.status === 'incomplete') {
      const empty = placements.findIndex(placement => !placement);
      if (empty !== -1) selectLayer(empty);
      setFeedback('请先放满五层圆盘。', 'error');
    } else if (preview.status === 'count') {
      ui.assemblyMode.textContent = '待换盘';
      setFeedback('有圆盘的点数与对应层的顶点数不同，请换盘。', 'error');
    } else {
      animateConnection();
    }
  }

  function prepareDemo() {
    clearAssembly();
    if (finished === null) finished = performance.now();
    const makeStep = ({ discId, shift }, layer, type) => ({
      type, discId, shift, layer, duration: type === 'pick' ? 890 : 1260,
    });
    const steps = [
      { type: 'observe', duration: 1000 },
      ...puzzle.solution.map((solution, layer) => makeStep(solution, layer, 'pick')),
      ...puzzle.solution.map((solution, layer) => makeStep(solution, layer, 'rotate')),
      { type: 'connect', duration: (reducedMotion.matches ? 0 : connectionDuration()) + 800 },
    ];
    let duration = 0;
    for (const step of steps) {
      step.start = duration;
      duration += step.duration;
      step.end = duration;
    }
    demo = { steps, duration, elapsed: 0, state: 'playing', step: null, pickedCount: 0 };
    ui.demoToolbar.hidden = false;
    ui.demoProgress.value = 0;
    ui.assemblyMode.textContent = '等待取盘';
    setFeedback('可暂停演示，拖动查看两侧的对应关系。');
    updateTime();
    updateObservation();
    sync();
  }

  function revealDemoStep(step) {
    if (step.layer !== undefined) selectedLayer = step.layer;
    if (step.type === 'observe') {
      ui.demoStep.textContent = `观察 ${puzzle.id} · ${puzzle.name}`;
      ui.demoNarration.textContent = '从上到下，找出五片点数、半径和夹角都吻合的圆盘。';
    } else if (step.type === 'pick') {
      ui.demoStep.textContent = `取盘 ${step.layer + 1} / 5`;
      ui.demoNarration.textContent = `从候选架取出 ${discName(step.discId)} 号盘，装入${layerName(step.layer)}。`;
      ui.assemblyMode.textContent = '正在取盘';
      const card = cards[step.discId - 1];
      if (window.matchMedia('(min-width: 821px)').matches && ui.discGrid.scrollHeight > ui.discGrid.clientHeight) {
        ui.discGrid.scrollTo({ top: card.offsetTop - ui.discGrid.clientHeight / 2 + card.offsetHeight / 2,
          behavior: reducedMotion.matches ? 'instant' : 'smooth' });
      }
    } else if (step.type === 'rotate') {
      ui.demoStep.textContent = `旋转 ${step.layer + 1} / 5`;
      ui.demoNarration.textContent = `将${layerName(step.layer)}的 ${discName(step.discId)} 号盘顺时针旋转 ${degrees(step.shift)}。`;
      ui.assemblyMode.textContent = '逐层旋转';
      if (step.layer === 0) setView('top');
      if (step.layer === 1) showWhole();
    } else {
      ui.demoStep.textContent = '逐段连线';
      ui.demoNarration.textContent = '每次几条边，从一个顶点逐渐伸向另一个顶点。';
      ui.assemblyMode.textContent = '逐段连线';
      connectionProgress = reducedMotion.matches ? 1 : 0;
      preview = geo.evaluate(puzzle, discs, placements);
      showWhole();
    }
  }

  function demoFrame(timestamp) {
    demo.elapsed = Math.max(demo.elapsed, Math.min(timestamp - demo.started, demo.duration));
    const step = demo.steps.find(phase => demo.elapsed < phase.end) ?? demo.steps.at(-1);
    const stageChanged = step !== demo.step;
    demo.step = step;
    for (const [layer, solution] of puzzle.solution.entries()) {
      const pick = demo.steps[layer + 1];
      const rotate = demo.steps[layer + 1 + puzzle.solution.length];
      if (demo.elapsed < pick.start + 290) continue;
      const arrival = clamp((demo.elapsed - pick.start - 290) / 380);
      const rotation = clamp((demo.elapsed - rotate.start) / (rotate.duration - 270));
      arrivals[layer] = reducedMotion.matches ? 1 : ease(arrival);
      placements[layer] = {
        discId: solution.discId,
        shift: solution.shift * (reducedMotion.matches ? Number(rotation > 0) : ease(rotation)),
      };
    }
    if (stageChanged) revealDemoStep(step);
    if (step.type === 'connect') {
      connectionProgress = reducedMotion.matches ? 1 : clamp((demo.elapsed - step.start) / connectionDuration());
    }
    const pickedCount = placements.filter(Boolean).length;
    if (stageChanged || pickedCount !== demo.pickedCount) {
      demo.pickedCount = pickedCount;
      updateLibrary();
      updateControls();
    }
    ui.demoProgress.value = demo.elapsed / demo.duration;
    updateTray();
    draw();

    if (demo.elapsed >= demo.duration) {
      animation = 0;
      demo.state = 'complete';
      ui.demoPlay.textContent = '重播演示';
      ui.roundState.textContent = '演示完成';
      ui.assemblyMode.textContent = '完全重合';
      ui.demoNarration.textContent = '全部边已连通，两侧多面体完全重合。';
      setFeedback('五片圆盘取盘、旋转和连线演示完成。', 'success');
    } else {
      animation = requestAnimationFrame(demoFrame);
    }
  }

  function toggleDemo() {
    if (demo?.state === 'playing') {
      cancelAnimationFrame(animation);
      animation = 0;
      demo.state = 'paused';
      ui.demoPlay.textContent = '继续演示';
      ui.roundState.textContent = '演示暂停';
      return;
    }
    if (demo === null || demo.state === 'complete') prepareDemo();
    demo.state = 'playing';
    demo.started = performance.now() - demo.elapsed;
    ui.demoPlay.textContent = '暂停演示';
    ui.roundState.textContent = '演示中';
    animation = requestAnimationFrame(demoFrame);
  }

  ui.questions.addEventListener('click', (event) => {
    const control = event.target.closest('[data-question]');
    if (!control || Number(control.dataset.question) === question) return;
    question = Number(control.dataset.question);
    startRound();
  });
  ui.nextButton.addEventListener('click', () => {
    if (question >= questions.length - 1) return;
    question++;
    startRound();
  });
  ui.resetButton.addEventListener('click', startRound);
  ui.demoPlay.addEventListener('click', toggleDemo);
  ui.submitButton.addEventListener('click', submit);
  ui.rulesButton.addEventListener('click', () => ui.rules.showModal());
  ui.closeRules.addEventListener('click', () => ui.rules.close());

  ui.views.addEventListener('click', (event) => {
    const control = event.target.closest('[data-view]');
    if (control) setView(control.dataset.view);
  });
  ui.scopeButton.addEventListener('click', () => {
    if (wholeView) {
      wholeView = false;
      updateObservation();
    } else {
      showWhole();
    }
  });
  ui.tray.addEventListener('click', (event) => {
    const control = event.target.closest('[data-layer]');
    if (control) selectLayer(Number(control.dataset.layer));
  });
  ui.pickLayer.addEventListener('change', () => selectLayer(Number(ui.pickLayer.value)));
  ui.discGrid.addEventListener('click', (event) => {
    const control = event.target.closest('[data-disc]');
    if (control) placeDisk(Number(control.dataset.disc));
  });
  ui.returnDisk.addEventListener('click', () => {
    if (isLocked()) return;
    placements[selectedLayer] = null;
    markEdited();
  });
  ui.angle.addEventListener('change', () => turn(Number(ui.angle.value)));
  ui.turnLeft.addEventListener('click', () => turn((placements[selectedLayer]?.shift ?? 0) - 1));
  ui.turnRight.addEventListener('click', () => turn((placements[selectedLayer]?.shift ?? 0) + 1));

  function orbit(dx, dy) {
    camera.az += dx;
    if (camera.mode !== 'top') {
      camera.el = Math.max(0, Math.min(1.43, camera.el + dy));
      if (camera.mode === 'front') camera.mode = 'orbit';
    }
    updateObservation();
  }

  for (const canvas of canvases) {
    canvas.addEventListener('pointerdown', (event) => {
      if (!event.isPrimary || event.button !== 0) return;
      drag = { id: event.pointerId, x: event.clientX, y: event.clientY };
      canvas.setPointerCapture(event.pointerId);
    });
    canvas.addEventListener('pointermove', (event) => {
      if (drag?.id !== event.pointerId) return;
      const dx = event.clientX - drag.x;
      const dy = event.clientY - drag.y;
      if (dx || dy) orbit(dx * 0.012, dy * 0.010);
      drag.x = event.clientX;
      drag.y = event.clientY;
    });
    canvas.addEventListener('lostpointercapture', () => { drag = null; });
    canvas.addEventListener('keydown', (event) => {
      const deltas = { ArrowLeft: [-0.13, 0], ArrowRight: [0.13, 0], ArrowUp: [0, -0.10], ArrowDown: [0, 0.10] };
      const direction = deltas[event.key];
      if (!direction) return;
      event.preventDefault();
      orbit(...direction);
    });
  }

  startRound();
  setInterval(updateTime, 250);
  const observer = new ResizeObserver(draw);
  canvases.forEach(canvas => observer.observe(canvas));
})();
