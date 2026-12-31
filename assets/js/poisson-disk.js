  (() => {
    const canvas = document.querySelector("#poisson-trees");
    const ctx = canvas.getContext("2d");
    const width = canvas.width;
    const height = canvas.height;

    const radiusInput = document.querySelector("#poisson-radius");
    const sizeInput = document.querySelector("#poisson-tree-size");
    const triesInput = document.querySelector("#poisson-tries");
    const modePoisson = document.querySelector("#poisson-mode-poisson");
    const modeRandom = document.querySelector("#poisson-mode-random");
    const resampleButton = document.querySelector("#poisson-resample");
    const animateButton = document.querySelector("#poisson-animate");
    const overlayInput = document.querySelector("#poisson-overlay");
    const framerateInput = document.querySelector("#poisson-framerate");

    // State of the interactive demo. mode is "poisson" or "random".
    let mode = "poisson";
    let animation = null;
    let scene = null;

    // Small deterministic PRNG.
    function makeRng(seed) {
      let state = seed >>> 0;
      return () => {
        state = (state * 1664525 + 1013904223) >>> 0;
        return state / 4294967296;
      };
    }

    // A step-based Poisson sampler. step() performs one round of the outer
    // loop and reports whether the active set is exhausted. This makes it
    // easy to draw the forest incrementally for the animation.
    function poissonSampler(w, h, radius, tries, rng) {
      // --- Setup: a background grid that keeps distance checks local ---
      // Cells are radius / sqrt(2) wide. That guarantees no two points can
      // ever share a cell, so a lookup only has to inspect neighbours.
      const cell = radius / Math.SQRT2;
      const cols = Math.ceil(w / cell);
      const rows = Math.ceil(h / cell);
      const grid = new Array(cols * rows).fill(-1);
      const points = [];
      const active = [];

      const at = (x, y) => grid[y * cols + x];
      const index = (x, y) => y * cols + x;
      const cellOf = (p) => ({ x: Math.floor(p.x / cell), y: Math.floor(p.y / cell) });

      // --- Rejection test: is p at least radius away from every point? ---
      // Only the 5x5 block of grid cells around p can contain a point that
      // close, so this is a constant-cost check instead of a full scan.
      function isFarEnough(p) {
        const c = cellOf(p);
        for (let y = Math.max(0, c.y - 2); y <= Math.min(rows - 1, c.y + 2); y++) {
          for (let x = Math.max(0, c.x - 2); x <= Math.min(cols - 1, c.x + 2); x++) {
            const other = points[at(x, y)];
            if (other) {
              const dx = other.x - p.x;
              const dy = other.y - p.y;
              if (dx * dx + dy * dy < radius * radius) return false;
            }
          }
        }
        return true;
      }

      function insert(p) {
        const c = cellOf(p);
        grid[index(c.x, c.y)] = points.length;
        points.push(p);
        active.push(p);
      }

      // --- Seed: one random point near the centre of the canvas ---
      insert({ x: w / 3 + rng() * w / 3, y: h / 3 + rng() * h / 3 });

      // --- Main loop: grow the set one round at a time ---
      // One round picks an active point, tries random candidates in the ring
      // between radius and 2 * radius, and retires the point when all fail.
      function step() {
        if (active.length === 0) return { done: true, added: 0 };

        const pick = Math.floor(rng() * active.length);
        const origin = active[pick];
        let added = 0;
        // Recorded so the animation can show which candidates were tried.
        const candidates = [];

        // Try up to `tries` candidates on the annulus around the origin.
        for (let attempt = 0; attempt < tries; attempt++) {
          const angle = rng() * Math.PI * 2;
          const distance = radius * (1 + rng());
          const p = {
            x: origin.x + Math.cos(angle) * distance,
            y: origin.y + Math.sin(angle) * distance
          };
          // Candidates outside the canvas are silently discarded.
          if (p.x < 0 || p.y < 0 || p.x >= w || p.y >= h) continue;
          // A candidate too close to an existing point is a visible rejection.
          if (!isFarEnough(p)) {
            candidates.push({ x: p.x, y: p.y, ok: false });
            continue;
          }
          // The first candidate that fits is accepted and becomes active.
          candidates.push({ x: p.x, y: p.y, ok: true });
          insert(p);
          added = 1;
          break;
        }

        // All candidates failed: retire this point from the active set.
        if (added === 0) {
          active[pick] = active[active.length - 1];
          active.pop();
        }

        return { done: active.length === 0, added, origin, candidates, radius };
      }

      return { step, points };
    }

    // Uniform random points. The radius is ignored here, which is exactly
    // the clumpy distribution Poisson disk sampling tries to avoid.
    function randomSampler(w, h, count, rng) {
      const points = [];
      let remaining = count;

      function step() {
        if (remaining <= 0) return { done: true, added: 0 };
        points.push({ x: rng() * w, y: rng() * h });
        remaining--;
        return { done: remaining <= 0, added: 1 };
      }

      return { step, points };
    }

    function clearCanvas() {
      ctx.fillStyle = "#1b2a1b";
      ctx.fillRect(0, 0, width, height);
    }

    function treeColour(y) {
      // Darker greens towards the top of the canvas for a sense of depth.
      const depth = y / height;
      const green = Math.round(70 + depth * 90);
      return `rgb(${20 + Math.round(depth * 20)}, ${green}, ${30})`;
    }

    function drawTree(x, y, scale, colour, wobble) {
      ctx.fillStyle = "#4a3320";
      ctx.fillRect(x - 1.5 * scale, y, 3 * scale, 7 * scale);

      const width3 = (9 + wobble) * scale;
      const height3 = 10 * scale;
      ctx.fillStyle = colour;
      for (let layer = 0; layer < 3; layer++) {
        const top = y - height3 + layer * height3 * 0.3;
        const spread = 0.6 + layer * 0.2;
        ctx.beginPath();
        ctx.moveTo(x, top - 4 * scale);
        ctx.lineTo(x - width3 * spread, top + height3 * 0.55);
        ctx.lineTo(x + width3 * spread, top + height3 * 0.55);
        ctx.closePath();
        ctx.fill();
      }
    }

    // Show one algorithm round: the active point, the radius it is checked
    // against, the ring candidates are drawn from, and each rejected or
    // accepted candidate.
    function drawRoundOverlay(round, alpha) {
      if (!round || !round.origin || alpha <= 0) return;
      const { origin, candidates, radius } = round;

      // Radius under consideration around the active point.
      ctx.save();
      ctx.globalAlpha = alpha;
      ctx.beginPath();
      ctx.arc(origin.x, origin.y, radius, 0, Math.PI * 2);
      ctx.strokeStyle = "rgba(255, 255, 255, 0.55)";
      ctx.lineWidth = 1;
      ctx.setLineDash([4, 4]);
      ctx.stroke();
      ctx.restore();

      // Outer boundary of the annulus candidates are picked from.
      ctx.save();
      ctx.globalAlpha = alpha;
      ctx.beginPath();
      ctx.arc(origin.x, origin.y, radius * 2, 0, Math.PI * 2);
      ctx.strokeStyle = "rgba(255, 255, 255, 0.18)";
      ctx.lineWidth = 1;
      ctx.setLineDash([2, 6]);
      ctx.stroke();
      ctx.restore();

      // Active point.
      ctx.save();
      ctx.globalAlpha = alpha;
      ctx.fillStyle = "#ffd54f";
      ctx.beginPath();
      ctx.arc(origin.x, origin.y, 3, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();

      // Candidates: red rings were rejected, green dots were accepted.
      ctx.save();
      ctx.globalAlpha = alpha;
      for (const c of candidates) {
        ctx.beginPath();
        ctx.arc(c.x, c.y, 4, 0, Math.PI * 2);
        if (c.ok) {
          ctx.fillStyle = "rgba(120, 255, 140, 0.9)";
          ctx.fill();
        } else {
          ctx.strokeStyle = "rgba(255, 90, 90, 0.85)";
          ctx.lineWidth = 1.5;
          ctx.stroke();
        }
      }
      ctx.restore();
    }

    // Build a sampler for the current settings. Random mode keeps the total
    // number of trees roughly comparable by deriving a count from the radius.
    function buildSampler(radius, tries, rng) {
      if (mode === "random") {
        const area = width * height;
        const count = Math.round(area / (radius * radius * 2.2));
        return randomSampler(width, height, count, rng);
      }
      return poissonSampler(width, height, radius, tries, rng);
    }

    // Repaint the current forest. Keeping the scene around lets the overlay
    // checkbox toggle the last round without resampling the forest.
    function paintScene() {
      if (!scene) return;
      const { sampler, treeScale, wobbles, round } = scene;
      clearCanvas();
      for (let i = 0; i < sampler.points.length; i++) {
        const p = sampler.points[i];
        drawTree(p.x, p.y, treeScale, treeColour(p.y), wobbles[i] ?? 0);
      }
      if (mode === "poisson" && overlayInput.checked) {
        drawRoundOverlay(round, 1);
      }
    }

    function stopAnimation() {
      if (animation) {
        clearTimeout(animation.timer);
        animation = null;
      }
      animateButton.setAttribute("aria-pressed", "false");
      animateButton.textContent = "Animate";
    }

    // Render a full forest instantly.
    function render() {
      stopAnimation();
      const radius = Number(radiusInput.value);
      const treeScale = Number(sizeInput.value);
      const tries = Number(triesInput.value);
      const rng = makeRng(Date.now());

      const sampler = buildSampler(radius, tries, rng);
      let result = { done: false };
      while (!result.done) result = sampler.step();

      const wobbles = sampler.points.map(() => (rng() - 0.5) * 6);
      scene = { sampler, treeScale, wobbles, round: null };
      paintScene();
    }

    // Draw the forest step by step so the growth pattern becomes visible.
    function animate() {
      stopAnimation();

      const radius = Number(radiusInput.value);
      const treeScale = Number(sizeInput.value);
      const tries = Number(triesInput.value);
      const rng = makeRng(Date.now());

      const sampler = buildSampler(radius, tries, rng);
      const wobbles = [];
      scene = { sampler, treeScale, wobbles, round: null };

      animateButton.setAttribute("aria-pressed", "true");
      animateButton.textContent = "Stop";

      // Dwell mode: one algorithm round is shown at a time and held on screen
      // for a fixed time. The slider is read on every tick, so moving it
      // speeds the animation up or slows it down immediately.
      const interval = 1000 / 60;
      let lastAdvance = performance.now();
      let shownRound = null;
      let finished = false;

      function tick() {
        const now = performance.now();
        const dwell = 1000 / Number(framerateInput.value);

        // Advance at most one round per frame. The slider is capped at the
        // display rate, so the forest stays in step with its overlay.
        if (!finished && now - lastAdvance >= dwell) {
          const result = sampler.step();
          if (result.origin) shownRound = result;
          finished = result.done;
          lastAdvance = now;
        }

        while (wobbles.length < sampler.points.length) {
          wobbles.push((rng() - 0.5) * 6);
        }
        scene.round = shownRound;
        paintScene();

        if (finished) {
          stopAnimation();
          return;
        }
        animation.timer = setTimeout(tick, interval);
      }

      animation = { timer: setTimeout(tick, interval) };
    }

    function syncOutputs() {
      document.querySelector("#poisson-radius-value").textContent = `${radiusInput.value} px`;
      document.querySelector("#poisson-tree-size-value").textContent = Number(sizeInput.value).toFixed(2);
      document.querySelector("#poisson-tries-value").textContent = triesInput.value;
      document.querySelector("#poisson-framerate-value").textContent = `${framerateInput.value} / s`;
      document.querySelector("#poisson-overlay-value").textContent = overlayInput.checked ? "on" : "off";
    }

    function applyModeStyle() {
      const isPoisson = mode === "poisson";
      modePoisson.setAttribute("aria-pressed", String(isPoisson));
      modeRandom.setAttribute("aria-pressed", String(!isPoisson));
      // The radius has no effect in random mode.
      radiusInput.disabled = !isPoisson;
      radiusInput.parentElement.classList.toggle("is-disabled", !isPoisson);
    }

    radiusInput.addEventListener("input", () => { syncOutputs(); render(); });
    sizeInput.addEventListener("input", () => { syncOutputs(); render(); });
    triesInput.addEventListener("input", syncOutputs);
    triesInput.addEventListener("change", render);
    framerateInput.addEventListener("input", syncOutputs);
    overlayInput.addEventListener("change", () => { syncOutputs(); paintScene(); });
    resampleButton.addEventListener("click", render);

    modePoisson.addEventListener("click", () => {
      mode = "poisson";
      applyModeStyle();
      render();
    });
    modeRandom.addEventListener("click", () => {
      mode = "random";
      applyModeStyle();
      render();
    });

    animateButton.addEventListener("click", () => {
      if (animation) {
        stopAnimation();
      } else {
        animate();
      }
    });

    syncOutputs();
    applyModeStyle();
    render();
  })();

  (() => {
    const screen = document.querySelector("#poisson-terminal");
    const radiusInput = document.querySelector("#poisson-terminal-radius");
    const triesInput = document.querySelector("#poisson-terminal-tries");
    const modePoisson = document.querySelector("#poisson-terminal-mode-poisson");
    const modeRandom = document.querySelector("#poisson-terminal-mode-random");
    const resampleButton = document.querySelector("#poisson-terminal-resample");
    const radiusValue = document.querySelector("#poisson-terminal-radius-value");
    const triesValue = document.querySelector("#poisson-terminal-tries-value");
    // A fixed 80 x 24 terminal grid. Only the trees become elements; the
    // background is the pre element itself, so the DOM stays small.
    const WIDTH = 80;
    const HEIGHT = 24;
    const GLYPH = "T";
    const EMPTY = " ";
    let mode = "poisson";
    let currentPoints = [];
    // Small deterministic PRNG.
    function makeRng(seed) {
      let state = seed >>> 0;
      return () => {
        state = (state * 1664525 + 1013904223) >>> 0;
        return state / 4294967296;
      };
    }
    // Poisson disk sampling with a uniform grid to keep the distance checks
    // local. Cells are radius / sqrt(2) wide, so any point within radius lies
    // in the 5x5 neighbourhood around the candidate.
    function samplePoisson(rng, radius, tries) {
      // --- Setup: background grid for constant-time distance checks ---
      const cell = radius / Math.SQRT2;
      const cols = Math.ceil(WIDTH / cell);
      const rows = Math.ceil(HEIGHT / cell);
      const grid = new Array(cols * rows).fill(-1);
      const points = [];
      const active = [];
      const cellX = (x) => Math.floor(x / cell);
      const cellY = (y) => Math.floor(y / cell);
      // --- Rejection test: is (x, y) at least radius away from all points? ---
      // Only the 5x5 block of cells around the candidate can hold a point
      // within radius, so the scan stays constant no matter how many trees
      // the screen already has.
      const fits = (x, y) => {
        const cx = cellX(x);
        const cy = cellY(y);
        for (let gy = Math.max(0, cy - 2); gy <= Math.min(rows - 1, cy + 2); gy++) {
          for (let gx = Math.max(0, cx - 2); gx <= Math.min(cols - 1, cx + 2); gx++) {
            const index = grid[gy * cols + gx];
            if (index === -1) continue;
            const [px, py] = points[index];
            if ((px - x) ** 2 + (py - y) ** 2 < radius ** 2) return false;
          }
        }
        return true;
      };
      const insert = (x, y) => {
        grid[cellY(y) * cols + cellX(x)] = points.length;
        points.push([x, y]);
        active.push([x, y]);
      };
      // --- Seed: one random cell, the only active point at the start ---
      insert(Math.floor(rng() * WIDTH), Math.floor(rng() * HEIGHT));
      // --- Main loop: keep growing while any active point has room ---
      while (active.length > 0) {
        // Pick one active point to grow from.
        const pick = Math.floor(rng() * active.length);
        const [ox, oy] = active[pick];
        let accepted = false;
        // --- Candidate ring: between radius and 2 * radius around it ---
        for (let attempt = 0; attempt < tries; attempt++) {
          const angle = rng() * 2 * Math.PI;
          const distance = radius * (1 + rng());
          // Snap to whole cells: a terminal can only print on the grid.
          const x = Math.round(ox + Math.cos(angle) * distance);
          const y = Math.round(oy + Math.sin(angle) * distance);
          // Off-screen candidates are dropped without a trace.
          if (x < 0 || x >= WIDTH || y < 0 || y >= HEIGHT) continue;
          // Too close to an existing tree: reject and try another.
          if (!fits(x, y)) continue;
          // First fitting candidate wins and becomes active itself.
          insert(x, y);
          accepted = true;
          break;
        }
        // Nothing fit: this point is done growing, so retire it.
        if (!accepted) {
          active[pick] = active[active.length - 1];
          active.pop();
        }
      }
      return points;
    }
    // Uniform random cells. The radius is ignored, which gives the clumpy
    // distribution Poisson disk sampling avoids.
    function sampleRandom(rng, radius) {
      const count = Math.round((WIDTH * HEIGHT) / (radius * radius * 2.2));
      const points = [];
      for (let i = 0; i < count; i++) {
        points.push([Math.floor(rng() * WIDTH), Math.floor(rng() * HEIGHT)]);
      }
      return points;
    }
    // Turn the points into 24 lines of text. Duplicate cells collapse into a
    // single tree, exactly like writing to the same terminal cell twice.
    function toLines(points) {
      const cells = new Set(points.map(([x, y]) => y * WIDTH + x));
      const tree = `<span class="tree">${GLYPH}</span>`;
      const rows = [];
      for (let y = 0; y < HEIGHT; y++) {
        const parts = [];
        for (let x = 0; x < WIDTH; x++) {
          const index = y * WIDTH + x;
          parts.push(cells.has(index) ? tree : EMPTY);
        }
        rows.push(parts.join(""));
      }
      return rows.join("\n");
    }
    function draw() {
      screen.innerHTML = toLines(currentPoints);
    }
    function render() {
      const radius = Number(radiusInput.value);
      const tries = Number(triesInput.value);
      const rng = makeRng(Date.now());
      currentPoints = mode === "random"
        ? sampleRandom(rng, radius)
        : samplePoisson(rng, radius, tries);
      draw();
    }
    function syncOutputs() {
      radiusValue.textContent = Number(radiusInput.value).toFixed(1);
      triesValue.textContent = triesInput.value;
    }
    function setMode(next) {
      mode = next;
      const isPoisson = mode === "poisson";
      modePoisson.setAttribute("aria-pressed", String(isPoisson));
      modeRandom.setAttribute("aria-pressed", String(!isPoisson));
      radiusInput.disabled = !isPoisson;
      radiusInput.parentElement.classList.toggle("is-disabled", !isPoisson);
      render();
    }
    radiusInput.addEventListener("input", () => { syncOutputs(); render(); });
    triesInput.addEventListener("input", () => { syncOutputs(); render(); });
    resampleButton.addEventListener("click", render);
    modePoisson.addEventListener("click", () => setMode("poisson"));
    modeRandom.addEventListener("click", () => setMode("random"));
    syncOutputs();
    setMode(mode);
  })();
