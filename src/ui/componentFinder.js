import { COMPONENTS_DATA, COMPONENT_ORDER } from '../data/componentsData.js';

/**
 * Collapsible top-right glassmorphic Component Finder tab.
 * Works for both Semicircular Arch and Rectangular Prism models:
 * clicking any component name highlights it in 3D and focuses the camera on it.
 */
export function createComponentFinder(container, { onSelect, onClear }) {
  const wrapper = document.createElement('aside');
  wrapper.className = 'component-finder glass-surface';
  wrapper.setAttribute('aria-label', 'Component Finder');

  wrapper.innerHTML = `
    <div class="cf-header">
      <button id="cf-toggle-btn" class="cf-toggle-btn" type="button" aria-expanded="false">
        <span class="cf-title-wrap">
          <span class="cf-dot" id="cf-active-dot"></span>
          <span class="cf-title" id="cf-toggle-label">Components</span>
        </span>
        <span class="cf-chevron" id="cf-chevron">▾</span>
      </button>
      <button id="cf-clear-btn" class="cf-clear-btn hidden" type="button" title="Clear selection">
        ×
      </button>
    </div>
    <div id="cf-list" class="cf-list hidden" role="list"></div>
  `;

  container.appendChild(wrapper);

  const toggleBtn = wrapper.querySelector('#cf-toggle-btn');
  const clearBtn = wrapper.querySelector('#cf-clear-btn');
  const listEl = wrapper.querySelector('#cf-list');
  const chevronEl = wrapper.querySelector('#cf-chevron');
  const toggleLabelEl = wrapper.querySelector('#cf-toggle-label');
  const activeDotEl = wrapper.querySelector('#cf-active-dot');

  let isOpen = false;
  let selectedId = null;
  let availableIds = [...COMPONENT_ORDER];

  function setExpanded(open) {
    isOpen = Boolean(open);
    listEl.classList.toggle('hidden', !isOpen);
    wrapper.classList.toggle('is-open', isOpen);
    toggleBtn.setAttribute('aria-expanded', String(isOpen));
    chevronEl.textContent = isOpen ? '▴' : '▾';
  }

  function updateHeaderState() {
    const spec = selectedId ? COMPONENTS_DATA[selectedId] : null;
    if (spec) {
      toggleLabelEl.textContent = spec.shortName;
      activeDotEl.style.backgroundColor = spec.diagramHex;
      activeDotEl.classList.add('is-visible');
      clearBtn.classList.remove('hidden');
    } else {
      toggleLabelEl.textContent = 'Components';
      activeDotEl.style.backgroundColor = 'transparent';
      activeDotEl.classList.remove('is-visible');
      clearBtn.classList.add('hidden');
    }
  }

  function renderList() {
    const ordered = COMPONENT_ORDER.filter((id) => availableIds.includes(id));
    listEl.innerHTML = ordered
      .map((id) => {
        const spec = COMPONENTS_DATA[id];
        if (!spec) return '';
        const isActive = id === selectedId;
        return `
          <button
            class="cf-item ${isActive ? 'is-active' : ''}"
            data-part="${id}"
            type="button"
          >
            <span class="cf-item-dot" style="background:${spec.diagramHex}"></span>
            <span class="cf-item-name">${spec.shortName}</span>
          </button>
        `;
      })
      .join('');

    listEl.querySelectorAll('.cf-item').forEach((btn) => {
      btn.addEventListener('click', () => {
        const partId = btn.dataset.part;
        if (selectedId === partId) {
          selectedId = null;
          updateHeaderState();
          renderList();
          if (onClear) onClear();
        } else {
          selectedId = partId;
          updateHeaderState();
          renderList();
          if (onSelect) onSelect(partId);
        }
      });
    });
  }

  toggleBtn.addEventListener('click', () => {
    setExpanded(!isOpen);
  });

  clearBtn.addEventListener('click', (e) => {
    e.stopPropagation();
    selectedId = null;
    updateHeaderState();
    renderList();
    if (onClear) onClear();
  });

  function setAvailableComponents(ids) {
    availableIds = Array.isArray(ids) ? ids : [...COMPONENT_ORDER];
    if (selectedId && !availableIds.includes(selectedId)) {
      selectedId = null;
      updateHeaderState();
    }
    renderList();
  }

  function clearSelection() {
    selectedId = null;
    updateHeaderState();
    renderList();
  }

  function getSelectedId() {
    return selectedId;
  }

  updateHeaderState();
  renderList();

  return {
    setAvailableComponents,
    clearSelection,
    getSelectedId,
    setExpanded,
  };
}
