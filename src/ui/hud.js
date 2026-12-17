import { CAMERA_PRESETS } from '../data/componentsData.js';

/**
 * Minimalist glassmorphic bottom dock controller:
 * - Door toggle + slider (0°–105°)
 * - Side Vent slider (0%–100%)
 * - Film: On/Off toggle
 * - Camera presets (Overview, Entry Door, Roll-Up Vent, Interior)
 */
export function createHud(container, callbacks) {
  const {
    onDoorToggle,
    onDoorRatioChange,
    onVentRatioChange,
    onFilmToggle,
    onCameraPreset,
  } = callbacks;

  container.innerHTML = `
    <div class="bottom-dock-wrap">
      <nav class="floating-dock glass-surface" aria-label="Scene Controls">
        <div class="dock-group">
          <button id="door-toggle-btn" class="dock-btn" type="button" title="Toggle Entry Door">
            Door
          </button>
          <input
            id="door-slider"
            class="dock-slider"
            type="range"
            min="0"
            max="105"
            step="1"
            value="0"
            aria-label="Entry door angle"
          />
          <span id="door-readout" class="dock-mono">0°</span>
        </div>

        <div class="dock-sep" aria-hidden="true"></div>

        <div class="dock-group">
          <span class="dock-label">Side Vent</span>
          <input
            id="vent-slider"
            class="dock-slider"
            type="range"
            min="0"
            max="100"
            step="1"
            value="0"
            aria-label="Roll-up side ventilation percentage"
          />
          <span id="vent-readout" class="dock-mono">0%</span>
        </div>

        <div class="dock-sep" aria-hidden="true"></div>

        <div class="dock-group">
          <button id="film-toggle-btn" class="dock-btn is-on" type="button" aria-pressed="true">
            Film: On
          </button>
        </div>

        <div class="dock-sep" aria-hidden="true"></div>

        <div class="dock-group dock-views">
          ${CAMERA_PRESETS.map(
            (p, idx) => `
            <button
              class="view-btn ${idx === 0 ? 'is-active' : ''}"
              data-preset="${p.id}"
              type="button"
            >
              ${p.label}
            </button>
          `
          ).join('')}
        </div>
      </nav>
    </div>
  `;

  const doorToggleBtn = container.querySelector('#door-toggle-btn');
  const doorSlider = container.querySelector('#door-slider');
  const doorReadout = container.querySelector('#door-readout');
  const ventSlider = container.querySelector('#vent-slider');
  const ventReadout = container.querySelector('#vent-readout');
  const filmToggleBtn = container.querySelector('#film-toggle-btn');
  const viewBtns = Array.from(container.querySelectorAll('.view-btn'));

  let filmOn = true;

  doorToggleBtn.addEventListener('click', () => onDoorToggle());

  doorSlider.addEventListener('input', (e) => {
    onDoorRatioChange(Number(e.target.value) / 105);
  });

  ventSlider.addEventListener('input', (e) => {
    onVentRatioChange(Number(e.target.value) / 100);
  });

  filmToggleBtn.addEventListener('click', () => {
    filmOn = !filmOn;
    filmToggleBtn.textContent = filmOn ? 'Film: On' : 'Film: Off';
    filmToggleBtn.classList.toggle('is-on', filmOn);
    filmToggleBtn.setAttribute('aria-pressed', String(filmOn));
    onFilmToggle(filmOn);
  });

  viewBtns.forEach((btn) => {
    btn.addEventListener('click', () => {
      const id = btn.dataset.preset;
      setActivePreset(id);
      onCameraPreset(id);
    });
  });

  function setDoorUI(ratio) {
    const deg = Math.round(ratio * 105);
    doorSlider.value = String(deg);
    doorReadout.textContent = `${deg}°`;
    doorToggleBtn.classList.toggle('is-on', deg > 5);
  }

  function setVentUI(ratio) {
    const pct = Math.round(ratio * 100);
    ventSlider.value = String(pct);
    ventReadout.textContent = `${pct}%`;
  }

  function setActivePreset(presetId) {
    viewBtns.forEach((btn) => {
      btn.classList.toggle('is-active', btn.dataset.preset === presetId);
    });
  }

  return {
    setDoorUI,
    setVentUI,
    setActivePreset,
  };
}
