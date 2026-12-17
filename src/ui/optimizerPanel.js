import {
  FEASIBLE_HEIGHT_MAX,
  FEASIBLE_HEIGHT_MIN,
  computeRectangularMetrics,
  computeSemicircularMetrics,
} from '../math/greenhouseOptimizer.js';

/**
 * Minimalist glassmorphic Optimizer Card where the calculus curve itself is the
 * sole interactive control: drag the point directly along S(r) or S(W) to morph
 * the 3D greenhouse in real time.
 */
export function createOptimizerPanel(container, { initialState, onChange }) {
  const state = {
    model: initialState.model || 'semicircular',
    area: initialState.area || 100,
    radius: initialState.radius || 2.0,
    rectWidth: initialState.rectWidth || 10.0,
    rectHeight: initialState.rectHeight || 2.0,
  };

  const panel = document.createElement('aside');
  panel.id = 'optimizer-panel';
  panel.className = 'optimizer-panel glass-surface';
  panel.setAttribute('aria-label', 'Calculus Curve Optimizer');
  container.appendChild(panel);

  let isDragging = false;

  function getMetrics() {
    if (state.model === 'semicircular') {
      return computeSemicircularMetrics({
        area: state.area,
        radius: state.radius,
        lockArea: true,
      });
    }
    return computeRectangularMetrics({
      area: state.area,
      width: state.rectWidth,
      height: state.rectHeight,
      lockArea: true,
    });
  }

  function getDomain() {
    if (state.model === 'semicircular') {
      return {
        xMin: 1.5,
        xMax: 3.0,
        optX: FEASIBLE_HEIGHT_MIN, // 2.00 m boundary minimum on [2.00, 2.50]
        curX: state.radius,
        axisLabel: 'r (m)',
      };
    }
    return {
      xMin: 4.5,
      xMax: 22.0,
      optX: Math.sqrt(state.area), // 10.00 m interior stationary minimum
      curX: state.rectWidth,
      axisLabel: 'W (m)',
    };
  }

  function evalS(x) {
    if (state.model === 'semicircular') {
      return (Math.PI * state.area) / 2 + Math.PI * x * x;
    }
    return state.area + 2 * state.rectHeight * (state.area / x + x);
  }

  function emitChange() {
    const metrics = getMetrics();
    render(metrics);
    onChange({ ...state }, metrics);
  }

  // SVG Layout constants
  const W = 280;
  const H = 148;
  const padL = 34;
  const padR = 14;
  const padT = 18;
  const padB = 24;
  const plotW = W - padL - padR;
  const plotH = H - padT - padB;

  function buildPlotData() {
    const dom = getDomain();
    const samples = [];
    for (let i = 0; i <= 56; i++) {
      const x = dom.xMin + (i / 56) * (dom.xMax - dom.xMin);
      samples.push({ x, y: evalS(x) });
    }
    let yMin = Math.min(...samples.map((p) => p.y));
    let yMax = Math.max(...samples.map((p) => p.y));
    const pad = Math.max(4, (yMax - yMin) * 0.14);
    yMin -= pad;
    yMax += pad;

    const toPx = (x) => padL + ((x - dom.xMin) / (dom.xMax - dom.xMin)) * plotW;
    const toPy = (y) => padT + (1 - (y - yMin) / (yMax - yMin)) * plotH;

    return { dom, samples, yMin, yMax, toPx, toPy };
  }

  function updateFromPointer(svgEl, clientX) {
    const rect = svgEl.getBoundingClientRect();
    const { dom } = buildPlotData();
    const relX = ((clientX - rect.left) / rect.width) * W;
    const frac = Math.max(0, Math.min(1, (relX - padL) / plotW));
    let nextX = dom.xMin + frac * (dom.xMax - dom.xMin);

    // Subtle magnetic snap to the calculus optimum when very close
    if (Math.abs(nextX - dom.optX) < (dom.xMax - dom.xMin) * 0.025) {
      nextX = dom.optX;
    }

    if (state.model === 'semicircular') {
      state.radius = Number(nextX.toFixed(2));
    } else {
      state.rectWidth = Number(nextX.toFixed(2));
    }
    emitChange();
  }

  function render(metrics = getMetrics()) {
    const isSemi = state.model === 'semicircular';
    const { dom, samples, yMin, yMax, toPx, toPy } = buildPlotData();

    const pathD = samples
      .map((p, idx) => `${idx === 0 ? 'M' : 'L'}${toPx(p.x).toFixed(1)},${toPy(p.y).toFixed(1)}`)
      .join(' ');

    const optXpx = toPx(dom.optX);
    const optYpx = toPy(evalS(dom.optX));
    const curXpx = toPx(Math.max(dom.xMin, Math.min(dom.xMax, dom.curX)));
    const curYpx = toPy(evalS(dom.curX));

    const feasibleBand = isSemi
      ? `<rect x="${toPx(FEASIBLE_HEIGHT_MIN).toFixed(1)}" y="${padT}" width="${(toPx(FEASIBLE_HEIGHT_MAX) - toPx(FEASIBLE_HEIGHT_MIN)).toFixed(1)}" height="${plotH}" rx="2" fill="rgba(15, 23, 42, 0.06)" />`
      : '';

    const dimSummary = isSemi
      ? `r = ${metrics.radius.toFixed(2)} m · L = ${metrics.length.toFixed(1)} m`
      : `W = ${metrics.width.toFixed(2)} m · L = ${metrics.length.toFixed(1)} m`;

    panel.innerHTML = `
      <div class="opt-tabs" role="tablist">
        <button class="opt-tab ${isSemi ? 'is-active' : ''}" data-model="semicircular" type="button">
          Semicircular
        </button>
        <button class="opt-tab ${!isSemi ? 'is-active' : ''}" data-model="rectangular" type="button">
          Rectangular
        </button>
      </div>

      <div class="opt-graph-wrap">
        <svg
          id="opt-curve-svg"
          viewBox="0 0 ${W} ${H}"
          class="opt-svg is-interactive"
          aria-label="Drag point along curve to adjust greenhouse dimensions"
        >
          ${feasibleBand}
          <line x1="${padL}" y1="${padT}" x2="${padL}" y2="${padT + plotH}" stroke="rgba(15,23,42,0.16)" stroke-width="1" />
          <line x1="${padL}" y1="${padT + plotH}" x2="${padL + plotW}" y2="${padT + plotH}" stroke="rgba(15,23,42,0.16)" stroke-width="1" />

          <!-- Dashed guide from current point to axes -->
          <line x1="${curXpx.toFixed(1)}" y1="${curYpx.toFixed(1)}" x2="${curXpx.toFixed(1)}" y2="${padT + plotH}" stroke="rgba(37,99,235,0.35)" stroke-dasharray="3 3" stroke-width="1" />

          <!-- S(r) or S(W) Curve -->
          <path d="${pathD}" fill="none" stroke="#0f172a" stroke-width="2" stroke-linecap="round" />

          <!-- Calculus Minimum Marker -->
          <circle id="opt-min-dot" cx="${optXpx.toFixed(1)}" cy="${optYpx.toFixed(1)}" r="4.5" fill="#16a34a" stroke="#ffffff" stroke-width="1.5" />
          <text x="${optXpx.toFixed(1)}" y="${Math.max(11, optYpx - 8).toFixed(1)}" text-anchor="middle" class="svg-min-label">MIN</text>

          <!-- Interactive Draggable Handle -->
          <circle cx="${curXpx.toFixed(1)}" cy="${curYpx.toFixed(1)}" r="10" fill="rgba(37,99,235,0.16)" />
          <circle cx="${curXpx.toFixed(1)}" cy="${curYpx.toFixed(1)}" r="5.5" fill="#2563eb" stroke="#ffffff" stroke-width="2" />

          <!-- Minimal Axis Ticks -->
          <text x="${padL - 5}" y="${padT + 7}" text-anchor="end" class="svg-tick">${Math.round(yMax)}</text>
          <text x="${padL - 5}" y="${padT + plotH}" text-anchor="end" class="svg-tick">${Math.round(yMin)}</text>
          <text x="${padL}" y="${H - 6}" text-anchor="start" class="svg-tick">${dom.xMin.toFixed(1)}</text>
          <text x="${padL + plotW / 2}" y="${H - 6}" text-anchor="middle" class="svg-tick">${dom.axisLabel}</text>
          <text x="${padL + plotW}" y="${H - 6}" text-anchor="end" class="svg-tick">${dom.xMax.toFixed(1)}</text>
        </svg>
      </div>

      <div class="opt-footer">
        <div class="opt-dim-line">
          <span class="opt-dim-text">${dimSummary}</span>
          <button
            id="opt-snap-chip"
            class="opt-snap-chip ${metrics.isAtOptimum ? 'is-optimal' : ''}"
            type="button"
            title="Snap to calculus minimum"
          >
            ${metrics.isAtOptimum ? 'Optimal' : 'Min'}
          </button>
        </div>
        <div class="opt-readouts">
          <div><span>Cover S</span><strong>${metrics.coverArea.toFixed(2)} m²</strong></div>
          <div><span>S / V</span><strong>${metrics.svRatio.toFixed(2)} m⁻¹</strong></div>
          <div><span>Cost</span><strong>${metrics.totalCostETB.toLocaleString()} ETB</strong></div>
        </div>
      </div>
    `;

    // Model tabs
    panel.querySelectorAll('.opt-tab').forEach((btn) => {
      btn.addEventListener('click', () => {
        state.model = btn.dataset.model;
        emitChange();
      });
    });

    // Snap to calculus minimum
    panel.querySelector('#opt-snap-chip').addEventListener('click', () => {
      if (state.model === 'semicircular') {
        state.radius = FEASIBLE_HEIGHT_MIN;
      } else {
        state.rectWidth = Number(Math.sqrt(state.area).toFixed(2));
      }
      emitChange();
    });

    // Interactive SVG curve drag/click
    const svgEl = panel.querySelector('#opt-curve-svg');
    svgEl.addEventListener('pointerdown', (e) => {
      isDragging = true;
      svgEl.setPointerCapture(e.pointerId);
      updateFromPointer(svgEl, e.clientX);
    });
    svgEl.addEventListener('pointermove', (e) => {
      if (!isDragging) return;
      updateFromPointer(svgEl, e.clientX);
    });
    svgEl.addEventListener('pointerup', (e) => {
      if (!isDragging) return;
      isDragging = false;
      if (svgEl.hasPointerCapture(e.pointerId)) {
        svgEl.releasePointerCapture(e.pointerId);
      }
    });
    svgEl.addEventListener('pointercancel', () => {
      isDragging = false;
    });
  }

  render();

  return {
    getState: () => ({ ...state }),
    getMetrics,
    refresh: () => render(),
  };
}
