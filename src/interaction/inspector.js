import * as THREE from 'three';
import { COMPONENTS_DATA } from '../data/componentsData.js';

function isEffectivelyVisible(object) {
  let current = object;
  while (current) {
    if (!current.visible) return false;
    current = current.parent;
  }
  return true;
}

/**
 * Raycasts strictly against greenhouse + Soil_Bed meshes (ignoring Farm_Terrain,
 * Dirt_Path, and instanced foliage), highlights hovered/selected assemblies, and
 * shows a clean cursor-following name pill on hover.
 */
export function createGreenhouseInspector({
  domElement,
  camera,
  componentMeshes,
  hoverPillElement,
  onSelect,
}) {
  const raycaster = new THREE.Raycaster();
  const pointer = new THREE.Vector2();

  let activeMap = componentMeshes;
  const pickableMeshes = [];

  function setComponentMeshes(newMap) {
    activeMap = newMap;
    pickableMeshes.length = 0;
    activeMap.forEach((meshes) => {
      meshes.forEach((mesh) => pickableMeshes.push(mesh));
    });
    refreshHighlights();
  }

  activeMap.forEach((meshes) => {
    meshes.forEach((mesh) => pickableMeshes.push(mesh));
  });

  let hoveredId = null;
  let selectedId = null;
  let downPos = null;

  function applyHighlight(componentId, mode) {
    if (!componentId || !activeMap.has(componentId)) return;
    const spec = COMPONENTS_DATA[componentId];
    const meshes = activeMap.get(componentId);

    meshes.forEach((mesh) => {
      const mat = mesh.material;
      if (!mat || !mat.emissive) return;

      if (mode === 'none') {
        mat.emissive.setHex(0x000000);
        mat.emissiveIntensity = 0;
      } else if (mode === 'hovered') {
        mat.emissive.set(spec.diagramHex);
        mat.emissiveIntensity = componentId === 'Poly_Film' ? 0.35 : 0.24;
      } else if (mode === 'selected') {
        mat.emissive.set(spec.diagramHex);
        mat.emissiveIntensity = componentId === 'Poly_Film' ? 0.55 : 0.42;
      }
    });
  }

  function refreshHighlights() {
    activeMap.forEach((_, id) => {
      if (id === selectedId) {
        applyHighlight(id, 'selected');
      } else if (id === hoveredId) {
        applyHighlight(id, 'hovered');
      } else {
        applyHighlight(id, 'none');
      }
    });
  }

  function showHoverPill(componentId, clientX, clientY) {
    if (!hoverPillElement) return;
    const spec = COMPONENTS_DATA[componentId];
    if (!spec) {
      hideHoverPill();
      return;
    }

    hoverPillElement.textContent = spec.name;
    hoverPillElement.classList.remove('hidden');

    const offset = 14;
    const rect = hoverPillElement.getBoundingClientRect();
    const x = Math.min(clientX + offset, window.innerWidth - rect.width - 12);
    const y = Math.min(clientY + offset, window.innerHeight - rect.height - 12);

    hoverPillElement.style.transform = `translate3d(${Math.max(12, x)}px, ${Math.max(12, y)}px, 0)`;
  }

  function hideHoverPill() {
    if (!hoverPillElement) return;
    hoverPillElement.classList.add('hidden');
  }

  function pickComponent(clientX, clientY) {
    const rect = domElement.getBoundingClientRect();
    pointer.x = ((clientX - rect.left) / rect.width) * 2 - 1;
    pointer.y = -((clientY - rect.top) / rect.height) * 2 + 1;

    raycaster.setFromCamera(pointer, camera);
    const visibleTargets = pickableMeshes.filter(isEffectivelyVisible);
    const hits = raycaster.intersectObjects(visibleTargets, false);

    return hits.length > 0 ? hits[0].object.userData.partName || null : null;
  }

  function handlePointerMove(event) {
    const hitId = pickComponent(event.clientX, event.clientY);
    if (hitId !== hoveredId) {
      hoveredId = hitId;
      refreshHighlights();
      domElement.style.cursor = hoveredId ? 'pointer' : 'grab';
    }

    if (hoveredId) {
      showHoverPill(hoveredId, event.clientX, event.clientY);
    } else {
      hideHoverPill();
    }
  }

  function handlePointerLeave() {
    hoveredId = null;
    hideHoverPill();
    domElement.style.cursor = 'grab';
    refreshHighlights();
  }

  function handlePointerDown(event) {
    downPos = { x: event.clientX, y: event.clientY };
  }

  function handlePointerUp(event) {
    if (!downPos) return;
    const dist = Math.hypot(event.clientX - downPos.x, event.clientY - downPos.y);
    downPos = null;
    if (dist > 5) return;

    const hitId = pickComponent(event.clientX, event.clientY);
    selectComponent(hitId);
  }

  function selectComponent(componentId) {
    selectedId = componentId && COMPONENTS_DATA[componentId] ? componentId : null;
    refreshHighlights();
    if (onSelect) {
      onSelect(selectedId ? COMPONENTS_DATA[selectedId] : null);
    }
  }

  domElement.addEventListener('pointermove', handlePointerMove);
  domElement.addEventListener('pointerleave', handlePointerLeave);
  domElement.addEventListener('pointerdown', handlePointerDown);
  domElement.addEventListener('pointerup', handlePointerUp);

  return {
    selectComponent,
    setComponentMeshes,
    getSelectedId: () => selectedId,
    refreshHighlights,
    dispose() {
      domElement.removeEventListener('pointermove', handlePointerMove);
      domElement.removeEventListener('pointerleave', handlePointerLeave);
      domElement.removeEventListener('pointerdown', handlePointerDown);
      domElement.removeEventListener('pointerup', handlePointerUp);
    },
  };
}
