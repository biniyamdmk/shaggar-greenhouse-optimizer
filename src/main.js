import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { RGBELoader } from 'three/examples/jsm/loaders/RGBELoader.js';
import './style.css';
import { CAMERA_PRESETS, COMPONENTS_DATA } from './data/componentsData.js';
import { applyPbrMaterialsToGreenhouse } from './materials/pbrLoader.js';
import { scatterRealFoliage } from './environment/foliageScatter.js';
import { createParametricGreenhouseFactory } from './models/parametricGreenhouses.js';
import { createHud } from './ui/hud.js';
import { createOptimizerPanel } from './ui/optimizerPanel.js';
import { createComponentFinder } from './ui/componentFinder.js';

async function init() {
  const canvas = document.getElementById('scene-canvas');
  const hudRoot = document.getElementById('hud-root');

  // 1. Renderer Configuration
  const renderer = new THREE.WebGLRenderer({
    canvas,
    antialias: true,
    powerPreference: 'high-performance',
  });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
  renderer.setSize(window.innerWidth, window.innerHeight);
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.0;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;

  // 2. Scene & Atmospheric Fog
  const scene = new THREE.Scene();
  scene.background = new THREE.Color(0xcfd8e3);
  scene.fog = new THREE.FogExp2(0xd2dbe4, 0.0065);

  const pmremGenerator = new THREE.PMREMGenerator(renderer);
  pmremGenerator.compileEquirectangularShader();

  new RGBELoader().load('/hdr/highland_sky.hdr', (hdrEquirect) => {
    const envRT = pmremGenerator.fromEquirectangular(hdrEquirect);
    hdrEquirect.dispose();

    scene.environment = envRT.texture;
    scene.environmentIntensity = 0.92;
    scene.background = envRT.texture;
    scene.backgroundBlurriness = 0.015;
  });

  // 3. Hemisphere + Directional Sun Lights (2048x2048 soft shadows)
  const hemiLight = new THREE.HemisphereLight(0xf1f5f9, 0x6c5e4b, 0.65);
  hemiLight.position.set(0, 25, 0);
  scene.add(hemiLight);

  const sunLight = new THREE.DirectionalLight(0xfffaf0, 2.35);
  sunLight.position.set(16, 24, -18);
  sunLight.castShadow = true;
  sunLight.shadow.mapSize.set(2048, 2048);
  sunLight.shadow.camera.near = 2;
  sunLight.shadow.camera.far = 75;
  sunLight.shadow.camera.left = -18;
  sunLight.shadow.camera.right = 18;
  sunLight.shadow.camera.top = 18;
  sunLight.shadow.camera.bottom = -18;
  sunLight.shadow.bias = -0.00035;
  sunLight.shadow.normalBias = 0.018;
  scene.add(sunLight);

  // 4. Camera & OrbitControls
  const camera = new THREE.PerspectiveCamera(
    42,
    window.innerWidth / window.innerHeight,
    0.1,
    200
  );
  const initialPreset = CAMERA_PRESETS[0];
  camera.position.set(...initialPreset.position);

  const controls = new OrbitControls(camera, renderer.domElement);
  controls.enableDamping = true;
  controls.dampingFactor = 0.065;
  controls.target.set(...initialPreset.target);
  controls.maxPolarAngle = Math.PI / 2 - 0.012;
  controls.minDistance = 0.85;
  controls.maxDistance = 60;
  controls.update();

  // Animation & Camera Tween State
  let currentDoorRatio = 0;
  let targetDoorRatio = 0;
  let currentVentRatio = 0;
  let targetVentRatio = 0;
  let filmVisible = true;
  let colorCodeMode = false;

  const camGoalPos = new THREE.Vector3(...initialPreset.position);
  const camGoalTarget = new THREE.Vector3(...initialPreset.target);
  let camTransitionActive = false;

  controls.addEventListener('start', () => {
    camTransitionActive = false;
  });

  function glideCameraTo(positionArr, targetArr) {
    camGoalPos.set(...positionArr);
    camGoalTarget.set(...targetArr);
    camTransitionActive = true;
  }

  // 5. Load Farm Terrain & Dirt Path from /models/semicircular_greenhouse.glb
  //    and initialize the Parametric Greenhouse Factory for live dimension optimization
  const gltfLoader = new GLTFLoader();
  const [gltf, greenhouseFactory] = await Promise.all([
    new Promise((resolve, reject) => {
      gltfLoader.load('/models/semicircular_greenhouse.glb', resolve, undefined, reject);
    }),
    createParametricGreenhouseFactory(),
  ]);

  const envGroup = new THREE.Group();
  envGroup.name = 'farmEnvironmentFromGLB';
  let farmTerrainMesh = null;

  // Extract Farm_Terrain from the GLB and apply natural ground texture (omit Dirt_Path)
  const toKeep = [];
  gltf.scene.traverse((obj) => {
    if (!obj.isMesh) return;
    obj.userData.partName = obj.name;
    if (obj.name === 'Farm_Terrain') {
      obj.castShadow = false;
      obj.receiveShadow = true;
      toKeep.push(obj);
      farmTerrainMesh = obj;
    }
  });
  toKeep.forEach((m) => envGroup.add(m));
  await applyPbrMaterialsToGreenhouse(envGroup);
  scene.add(envGroup);

  // 6. Active Parametric Greenhouse Instance & Dynamic Foliage Controller
  let activeGreenhouse = null;
  let hud = null;
  let componentFinder = null;
  let foliageController = null;
  let currentMetrics = { width: 4.0, length: 25.0, height: 2.0, radius: 2.0 };
  let highlightedPartId = null;
  let highlightedMeshes = [];

  function clearComponentHighlight() {
    highlightedMeshes.forEach((mesh) => {
      if (mesh.userData._origMat) {
        if (mesh.material && mesh.material !== mesh.userData._origMat) {
          mesh.material.dispose?.();
        }
        mesh.material = mesh.userData._origMat;
        delete mesh.userData._origMat;
      }
    });
    highlightedMeshes = [];
  }

  function getAvailablePartIds(gh) {
    if (!gh?.componentMeshes) return [];
    if (gh.componentMeshes instanceof Map) {
      return Array.from(gh.componentMeshes.entries())
        .filter(([, arr]) => Array.isArray(arr) && arr.length > 0)
        .map(([id]) => id);
    }
    return Object.keys(gh.componentMeshes);
  }

  function highlightComponent(partId) {
    clearComponentHighlight();
    highlightedPartId = partId;
    if (!partId || !activeGreenhouse) return;
    const cm = activeGreenhouse.componentMeshes;
    const meshes = cm instanceof Map ? (cm.get(partId) || []) : (cm?.[partId] || []);
    const spec = COMPONENTS_DATA[partId];
    const tint = spec?.diagramHex || '#38bdf8';

    meshes.forEach((mesh) => {
      if (!mesh || !mesh.material) return;
      mesh.userData._origMat = mesh.material;
      const hiMat = mesh.material.clone();
      if (hiMat.color) hiMat.color.set(tint);
      if (hiMat.emissive) {
        hiMat.emissive.set(tint);
        hiMat.emissiveIntensity = partId === 'Poly_Film' ? 0.25 : 0.48;
      }
      mesh.material = hiMat;
      highlightedMeshes.push(mesh);
    });
  }

  function focusOnComponent(partId, m) {
    const halfW = (m.width || 4.0) / 2;
    const halfL = (m.length || 25.0) / 2;
    const h = m.height || m.radius || 2.0;

    switch (partId) {
      case 'CHS_Hoops':
        glideCameraTo([halfW + 3.8, h + 1.2, -halfL - 3.2], [0, h * 0.55, -halfL + 3.5]);
        break;
      case 'Purlins':
        glideCameraTo([0.01, h + Math.max(12, halfL * 1.15), -2.5], [0.0, h * 0.65, 0.0]);
        break;
      case 'Poly_Film':
        glideCameraTo([halfW + 5.5, h + 2.0, -halfL - 4.5], [0, h * 0.5, -halfL * 0.25]);
        break;
      case 'Locking_Channels':
        glideCameraTo([halfW + 2.2, 1.15, -halfL - 1.8], [halfW, 0.55, -halfL + 2.5]);
        break;
      case 'Side_Vent_Mesh':
        glideCameraTo([halfW + 2.8, 1.05, -halfL - 1.2], [halfW, 0.45, -halfL + 3.0]);
        break;
      case 'Roll_Up_Tube':
        glideCameraTo([halfW + 2.0, 0.8, -halfL - 1.6], [halfW, 0.25, -halfL + 2.2]);
        break;
      case 'Manual_Crank':
        glideCameraTo([halfW + 0.95, 0.65, -halfL - 1.15], [halfW + 0.08, 0.22, -halfL - 0.06]);
        break;
      case 'Entry_Door':
        glideCameraTo([1.45, 1.25, -halfL - 3.2], [0, 1.0, -halfL]);
        break;
      case 'Concrete_Footings':
        glideCameraTo([halfW + 1.35, 0.65, -halfL - 1.35], [halfW, 0.12, -halfL]);
        break;
      default: {
        const span = Math.max(m.width, m.length);
        glideCameraTo([span * 0.46, 4.2, -(halfL + span * 0.34)], [0.0, 0.95, -1.0]);
      }
    }
  }

  scatterRealFoliage({
    scene,
    farmTerrainMesh,
    dirtPathMesh: null,
  })
    .then((ctrl) => {
      foliageController = ctrl;
      if (foliageController?.updateGreenhouseFootprint) {
        foliageController.updateGreenhouseFootprint(
          currentMetrics.width / 2,
          currentMetrics.length / 2
        );
      }
    })
    .catch((err) => {
      console.warn('Foliage loading skipped:', err);
    });

  function rebuildGreenhouse(optState, metrics) {
    currentMetrics = metrics;

    clearComponentHighlight();

    if (activeGreenhouse) {
      scene.remove(activeGreenhouse.root);
      activeGreenhouse.dispose();
    }

    activeGreenhouse =
      optState.model === 'rectangular'
        ? greenhouseFactory.buildRectangular({
            width: metrics.width,
            length: metrics.length,
            height: metrics.height,
          })
        : greenhouseFactory.buildSemicircular({
            radius: metrics.radius,
            length: metrics.length,
          });

    scene.add(activeGreenhouse.root);

    // Clear any shrubs/trees inside the updated greenhouse footprint
    if (foliageController?.updateGreenhouseFootprint) {
      foliageController.updateGreenhouseFootprint(metrics.width / 2, metrics.length / 2);
    }

    // Re-apply current UI states (Door, Vent, Film)
    activeGreenhouse.setDoorOpen(currentDoorRatio);
    activeGreenhouse.setVentOpen(currentVentRatio);
    activeGreenhouse.setFilmVisible(filmVisible);

    // Keep Component Finder in sync with the active model's parts
    if (componentFinder) {
      componentFinder.setAvailableComponents(getAvailablePartIds(activeGreenhouse));
      const activeId = componentFinder.getSelectedId();
      if (activeId) {
        highlightComponent(activeId);
      } else {
        highlightedPartId = null;
      }
    }
  }

  // Initial build at optimal 100 m² Semicircular Arch (r = 2.00 m, L = 25.00 m)
  const initialOptState = {
    model: 'semicircular',
    area: 100,
    lockArea: true,
    radius: 2.0,
    length: 25.0,
    rectWidth: 10.0,
    rectLength: 10.0,
    rectHeight: 2.0,
  };

  activeGreenhouse = greenhouseFactory.buildSemicircular({
    radius: initialOptState.radius,
    length: initialOptState.length,
  });
  scene.add(activeGreenhouse.root);

  // 7. Wire Minimalist Bottom HUD, Graph Optimizer Panel, & Collapsible Component Finder
  hud = createHud(hudRoot, {
    onDoorToggle: () => {
      targetDoorRatio = targetDoorRatio > 0.5 ? 0 : 1;
      hud.setDoorUI(targetDoorRatio);
    },
    onDoorRatioChange: (ratio) => {
      targetDoorRatio = ratio;
      hud.setDoorUI(ratio);
    },
    onVentRatioChange: (ratio) => {
      targetVentRatio = ratio;
      hud.setVentUI(ratio);
    },
    onFilmToggle: (visible) => {
      filmVisible = Boolean(visible);
      if (activeGreenhouse) activeGreenhouse.setFilmVisible(filmVisible);
    },
    onCameraPreset: (presetId) => {
      const m = optimizer.getMetrics();
      const halfL = m.length / 2;
      if (presetId === 'entry_door') {
        glideCameraTo([1.95, 1.35, -(halfL + 4.3)], [0.0, 0.95, -halfL]);
      } else if (presetId === 'roll_vent') {
        glideCameraTo([m.width / 2 + 2.6, 1.15, -(halfL + 2.7)], [m.width / 2 - 0.05, 0.45, -(halfL - 1.7)]);
      } else if (presetId === 'interior') {
        glideCameraTo([0.0, 1.25, -(halfL - 1.9)], [0.0, 1.0, halfL - 3.5]);
      } else {
        const span = Math.max(m.width, m.length);
        glideCameraTo([span * 0.46, 4.2, -(halfL + span * 0.34)], [0.0, 0.95, -1.0]);
      }
    },
  });

  const optimizer = createOptimizerPanel(hudRoot, {
    initialState: initialOptState,
    onChange: (nextState, nextMetrics) => {
      rebuildGreenhouse(nextState, nextMetrics);
    },
  });
  currentMetrics = optimizer.getMetrics();
  if (foliageController?.updateGreenhouseFootprint) {
    foliageController.updateGreenhouseFootprint(
      currentMetrics.width / 2,
      currentMetrics.length / 2
    );
  }

  componentFinder = createComponentFinder(hudRoot, {
    onSelect: (partId) => {
      highlightComponent(partId);
      focusOnComponent(partId, optimizer.getMetrics());
    },
    onClear: () => {
      highlightComponent(null);
    },
  });
  componentFinder.setAvailableComponents(getAvailablePartIds(activeGreenhouse));

  window.addEventListener('resize', () => {
    camera.aspect = window.innerWidth / window.innerHeight;
    camera.updateProjectionMatrix();
    renderer.setSize(window.innerWidth, window.innerHeight);
  });

  // 8. Frame-rate-independent Damping Loop
  let prevTime = performance.now();
  function animate(now) {
    requestAnimationFrame(animate);
    const dt = Math.min((now - prevTime) / 1000, 0.05);
    prevTime = now;

    const mechAlpha = 1 - Math.exp(-10 * dt);

    if (Math.abs(currentDoorRatio - targetDoorRatio) > 0.0005) {
      currentDoorRatio += (targetDoorRatio - currentDoorRatio) * mechAlpha;
      if (activeGreenhouse) activeGreenhouse.setDoorOpen(currentDoorRatio);
    } else if (currentDoorRatio !== targetDoorRatio) {
      currentDoorRatio = targetDoorRatio;
      if (activeGreenhouse) activeGreenhouse.setDoorOpen(currentDoorRatio);
    }

    if (Math.abs(currentVentRatio - targetVentRatio) > 0.0005) {
      currentVentRatio += (targetVentRatio - currentVentRatio) * mechAlpha;
      if (activeGreenhouse) activeGreenhouse.setVentOpen(currentVentRatio);
    } else if (currentVentRatio !== targetVentRatio) {
      currentVentRatio = targetVentRatio;
      if (activeGreenhouse) activeGreenhouse.setVentOpen(currentVentRatio);
    }

    if (camTransitionActive) {
      const camAlpha = 1 - Math.exp(-6.5 * dt);
      camera.position.lerp(camGoalPos, camAlpha);
      controls.target.lerp(camGoalTarget, camAlpha);

      if (
        camera.position.distanceTo(camGoalPos) < 0.015 &&
        controls.target.distanceTo(camGoalTarget) < 0.015
      ) {
        camera.position.copy(camGoalPos);
        controls.target.copy(camGoalTarget);
        camTransitionActive = false;
      }
    }

    controls.update();
    renderer.render(scene, camera);
  }

  requestAnimationFrame(animate);
}

init().catch((err) => {
  console.error('Failed to initialize 3D Greenhouse Inspector:', err);
});
