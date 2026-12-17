import * as THREE from 'three';
import { COMPONENTS_DATA } from '../data/componentsData.js';

const FOLDER_BASES = {
  concrete: ['Concrete026', 'concrete', 'Concrete'],
  soil: ['Ground038', 'soil', 'Soil', 'Ground'],
  steel: ['Metal032', 'steel', 'Steel', 'Metal'],
  plastic: ['Plastic013A', 'plastic', 'Plastic'],
  grass: ['grass_medium_01', 'textures/grass_medium_01', 'grass', 'Grass'],
};

const textureLoader = new THREE.TextureLoader();

/**
 * Probes candidate image URLs safely (verifying image MIME type so Vite's HTML
 * fallback never triggers false positives or loader crashes) and returns the first valid Texture.
 */
async function loadFirstAvailableTexture(candidateUrls, colorSpace, repeatX, repeatY) {
  for (const url of candidateUrls) {
    try {
      const res = await fetch(url, { method: 'HEAD' });
      const ct = res.headers.get('content-type') || '';
      if (!res.ok || !ct.startsWith('image/')) continue;

      const tex = await new Promise((resolve, reject) => {
        textureLoader.load(url, resolve, undefined, reject);
      });
      tex.colorSpace = colorSpace;
      tex.wrapS = THREE.RepeatWrapping;
      tex.wrapT = THREE.RepeatWrapping;
      tex.repeat.set(repeatX, repeatY);
      tex.anisotropy = 8;
      tex.needsUpdate = true;
      return tex;
    } catch {
      // Silently skip missing or unreadable candidate
    }
  }
  return null;
}

function buildCandidates(folder, suffixes, extensions = ['jpg', 'png']) {
  const bases = FOLDER_BASES[folder] || [folder];
  const urls = [];

  for (const base of bases) {
    for (const suffix of suffixes) {
      for (const ext of extensions) {
        urls.push(`/textures/${folder}/${base}${suffix}.${ext}`);
      }
    }
  }

  for (const suffix of suffixes) {
    const clean = suffix.replace(/^_/, '');
    for (const ext of extensions) {
      urls.push(`/textures/${folder}/${clean}.${ext}`);
    }
  }

  return [...new Set(urls)];
}

/**
 * Resiliently loads ambientCG-style PBR maps (`Color`, `NormalGL`/`Normal`, `Roughness`)
 * from `/textures/${folder}/`, skipping missing files without throwing errors.
 */
export async function loadPbrSet(folder, repeatX = 1, repeatY = 1, srgbColor = true) {
  const colorCandidates = buildCandidates(folder, [
    '_2K-JPG_Color',
    '_1K-JPG_Color',
    '_Color',
    '_diff_4k',
    '_diff_2k',
  ]);
  const normalCandidates = buildCandidates(folder, [
    '_2K-JPG_NormalGL',
    '_1K-JPG_NormalGL',
    '_NormalGL',
    '_2K-JPG_Normal',
    '_1K-JPG_Normal',
    '_Normal',
    '_nor_gl_2k',
  ]);
  const roughnessCandidates = buildCandidates(folder, [
    '_2K-JPG_Roughness',
    '_1K-JPG_Roughness',
    '_Roughness',
    '_rough_2k',
  ]);

  const [map, normalMap, roughnessMap] = await Promise.all([
    loadFirstAvailableTexture(
      colorCandidates,
      srgbColor ? THREE.SRGBColorSpace : THREE.NoColorSpace,
      repeatX,
      repeatY
    ),
    loadFirstAvailableTexture(normalCandidates, THREE.NoColorSpace, repeatX, repeatY),
    loadFirstAvailableTexture(roughnessCandidates, THREE.NoColorSpace, repeatX, repeatY),
  ]);

  return { map, normalMap, roughnessMap };
}

/**
 * Clones a loaded texture handle with custom UV tiling while sharing GPU image data.
 */
export function cloneTextureWithRepeat(tex, repeatX, repeatY) {
  if (!tex) return null;
  const cloned = tex.clone();
  cloned.wrapS = THREE.RepeatWrapping;
  cloned.wrapT = THREE.RepeatWrapping;
  cloned.repeat.set(repeatX, repeatY);
  cloned.needsUpdate = true;
  return cloned;
}

/**
 * Generates clean UV coordinates on any GLB BufferGeometry that lacks a `uv` attribute,
 * using part-appropriate projection (planar XZ for terrain/soil/path, cylindrical arch
 * for Poly_Film/Side_Vent_Mesh, and meter-scale triplanar box projection for steel/concrete).
 */
function ensureGeometryUVs(mesh, partName) {
  const geom = mesh.geometry;
  if (!geom) return;
  const pos = geom.getAttribute('position');
  if (!pos) return;

  if (!geom.getAttribute('normal')) {
    geom.computeVertexNormals();
  }
  const norm = geom.getAttribute('normal');

  if (!geom.getAttribute('uv')) {
    geom.computeBoundingBox();
    const bb = geom.boundingBox;
    const spanX = Math.max(0.001, bb.max.x - bb.min.x);
    const spanY = Math.max(0.001, bb.max.y - bb.min.y);
    const spanZ = Math.max(0.001, bb.max.z - bb.min.z);

    const uvs = new Float32Array(pos.count * 2);

    for (let i = 0; i < pos.count; i++) {
      const x = pos.getX(i);
      const y = pos.getY(i);
      const z = pos.getZ(i);

      if (partName === 'Farm_Terrain' || partName === 'Soil_Bed' || partName === 'Dirt_Path') {
        uvs[i * 2] = (x - bb.min.x) / spanX;
        uvs[i * 2 + 1] = (z - bb.min.z) / spanZ;
      } else if (partName === 'Side_Vent_Mesh') {
        uvs[i * 2] = (z - bb.min.z) / spanZ;
        uvs[i * 2 + 1] = (y - bb.min.y) / spanY;
      } else if (partName === 'Poly_Film') {
        const angle = Math.atan2(Math.max(0, y), x) / Math.PI;
        uvs[i * 2] = (z - bb.min.z) / spanZ;
        uvs[i * 2 + 1] = angle;
      } else {
        // Triplanar box projection in real-world meters for steel tubes, concrete piers & door
        const nx = norm ? Math.abs(norm.getX(i)) : 0;
        const ny = norm ? Math.abs(norm.getY(i)) : 1;
        const nz = norm ? Math.abs(norm.getZ(i)) : 0;

        if (ny >= nx && ny >= nz) {
          uvs[i * 2] = x;
          uvs[i * 2 + 1] = z;
        } else if (nx >= ny && nx >= nz) {
          uvs[i * 2] = z;
          uvs[i * 2 + 1] = y;
        } else {
          uvs[i * 2] = x;
          uvs[i * 2 + 1] = y;
        }
      }
    }

    geom.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
  }

  // Add subtle natural field-to-pad vertex color blending on Farm_Terrain
  if (partName === 'Farm_Terrain' && !geom.getAttribute('color')) {
    const colors = new Float32Array(pos.count * 3);
    const cEarthPad = new THREE.Color('#9c846b');
    const cMeadow = new THREE.Color('#95a362');
    const cHill = new THREE.Color('#869959');
    const tmp = new THREE.Color();

    for (let i = 0; i < pos.count; i++) {
      const x = pos.getX(i);
      const y = pos.getY(i);
      const z = pos.getZ(i);

      const dx = Math.max(0, Math.abs(x) - 2.6);
      const dz = Math.max(0, Math.abs(z) - 13.0);
      const d = Math.hypot(dx, dz);
      const fieldT = Math.max(0, Math.min(1, (d - 0.5) / 5.5));
      const hillT = Math.max(0, Math.min(1, (y - 0.5) / 4.0));

      tmp.copy(cEarthPad).lerp(cMeadow, fieldT).lerp(cHill, hillT);
      colors[i * 3] = tmp.r;
      colors[i * 3 + 1] = tmp.g;
      colors[i * 3 + 2] = tmp.b;
    }

    geom.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  }
}

/**
 * Generates a crisp procedural woven 40-50 mesh insect-net alpha & bump canvas texture.
 */
export function createInsectMeshMaps() {
  const size = 512;
  const alphaCanvas = document.createElement('canvas');
  const bumpCanvas = document.createElement('canvas');
  alphaCanvas.width = bumpCanvas.width = size;
  alphaCanvas.height = bumpCanvas.height = size;

  const aCtx = alphaCanvas.getContext('2d');
  const bCtx = bumpCanvas.getContext('2d');

  // Open pores (< 0.25 alphaTest)
  aCtx.fillStyle = 'rgb(20, 20, 20)';
  aCtx.fillRect(0, 0, size, size);
  bCtx.fillStyle = 'rgb(20, 20, 20)';
  bCtx.fillRect(0, 0, size, size);

  const step = 32;
  for (let y = 0; y < size; y += step) {
    const grad = aCtx.createLinearGradient(0, y - 5, 0, y + 5);
    grad.addColorStop(0, 'rgb(30,30,30)');
    grad.addColorStop(0.5, 'rgb(250,250,250)');
    grad.addColorStop(1, 'rgb(30,30,30)');
    aCtx.fillStyle = grad;
    aCtx.fillRect(0, y - 4, size, 8);

    bCtx.fillStyle = 'rgb(200,200,200)';
    bCtx.fillRect(0, y - 3, size, 6);
  }

  for (let x = 0; x < size; x += step) {
    const grad = aCtx.createLinearGradient(x - 5, 0, x + 5, 0);
    grad.addColorStop(0, 'rgb(30,30,30)');
    grad.addColorStop(0.5, 'rgb(255,255,255)');
    grad.addColorStop(1, 'rgb(30,30,30)');
    aCtx.fillStyle = grad;
    aCtx.fillRect(x - 4, 0, 8, size);

    bCtx.fillStyle = 'rgb(235,235,235)';
    bCtx.fillRect(x - 3, 0, 6, size);
  }

  const alphaMap = new THREE.CanvasTexture(alphaCanvas);
  const bumpMap = new THREE.CanvasTexture(bumpCanvas);
  [alphaMap, bumpMap].forEach((tex) => {
    tex.wrapS = THREE.RepeatWrapping;
    tex.wrapT = THREE.RepeatWrapping;
    tex.repeat.set(40, 2);
  });

  return { alphaMap, bumpMap };
}

/**
 * Applies scanned PBR materials onto the loaded GLB scene graph and returns
 * a Realistic / Color Key toggle controller preserving original PBR state.
 */
export async function applyPbrMaterialsToGreenhouse(gltfRoot) {
  const [soilMaps, concreteMaps, steelMaps, plasticMaps] = await Promise.all([
    loadPbrSet('soil', 8, 24, true),
    loadPbrSet('concrete', 4, 4, true),
    loadPbrSet('steel', 4, 1, true),
    loadPbrSet('plastic', 10, 4, true),
  ]);

  const insectMaps = createInsectMeshMaps();
  const originalMaterials = new WeakMap();

  function applyMaps(mat, maps, opts = {}) {
    if (maps.map && opts.useColor !== false) mat.map = maps.map;
    if (maps.normalMap) {
      mat.normalMap = maps.normalMap;
      mat.normalScale = new THREE.Vector2(opts.normalScale ?? 0.8, opts.normalScale ?? 0.8);
    }
    if (maps.roughnessMap) mat.roughnessMap = maps.roughnessMap;
    mat.needsUpdate = true;
  }

  gltfRoot.traverse((obj) => {
    if (!obj.isMesh) return;
    const partName = obj.userData.partName || obj.name;

    // Ensure every GLB mesh has valid UV coordinates (and vertex colors on Farm_Terrain)
    ensureGeometryUVs(obj, partName);

    if (partName === 'Soil_Bed') {
      const mat = new THREE.MeshStandardMaterial({
        color: '#a89682',
        roughness: 0.95,
        metalness: 0.0,
      });
      applyMaps(mat, {
        map: cloneTextureWithRepeat(soilMaps.map, 4, 18),
        normalMap: cloneTextureWithRepeat(soilMaps.normalMap, 4, 18),
        roughnessMap: cloneTextureWithRepeat(soilMaps.roughnessMap, 4, 18),
      }, { normalScale: 1.0 });
      obj.material = mat;
    } else if (partName === 'Farm_Terrain') {
      // Natural highland pasture/meadow ground (distinct from tilled Soil_Bed inside)
      const gSize = 512;
      const gCanvas = document.createElement('canvas');
      gCanvas.width = gCanvas.height = gSize;
      const gCtx = gCanvas.getContext('2d');
      gCtx.fillStyle = '#737f4b';
      gCtx.fillRect(0, 0, gSize, gSize);
      let s = 9182;
      const rng = () => {
        s = (s * 1664525 + 1013904223) >>> 0;
        return s / 4294967296;
      };
      for (let i = 0; i < 600; i++) {
        const px = rng() * gSize;
        const py = rng() * gSize;
        const pr = 10 + rng() * 34;
        gCtx.fillStyle =
          rng() > 0.5 ? 'rgba(92, 110, 56, 0.22)' : 'rgba(130, 128, 76, 0.20)';
        [
          [0, 0],
          [gSize, 0],
          [-gSize, 0],
          [0, gSize],
          [0, -gSize],
        ].forEach(([ox, oy]) => {
          gCtx.beginPath();
          gCtx.arc(px + ox, py + oy, pr, 0, Math.PI * 2);
          gCtx.fill();
        });
      }
      for (let i = 0; i < 14000; i++) {
        const px = rng() * gSize;
        const py = rng() * gSize;
        gCtx.fillStyle =
          rng() > 0.5 ? 'rgba(84, 102, 50, 0.25)' : 'rgba(148, 146, 98, 0.20)';
        gCtx.fillRect(px, py, 1.5, 1.5);
      }
      const meadowMap = new THREE.CanvasTexture(gCanvas);
      meadowMap.colorSpace = THREE.SRGBColorSpace;
      meadowMap.wrapS = THREE.RepeatWrapping;
      meadowMap.wrapT = THREE.RepeatWrapping;
      meadowMap.repeat.set(28, 28);
      meadowMap.anisotropy = 8;

      const mat = new THREE.MeshStandardMaterial({
        map: meadowMap,
        normalMap: cloneTextureWithRepeat(soilMaps.normalMap, 28, 28),
        normalScale: new THREE.Vector2(0.55, 0.55),
        roughnessMap: cloneTextureWithRepeat(soilMaps.roughnessMap, 28, 28),
        vertexColors: true,
        roughness: 0.94,
        metalness: 0.0,
      });
      obj.material = mat;
    } else if (partName === 'Dirt_Path') {
      const mat = new THREE.MeshStandardMaterial({
        color: '#d8c2a6',
        roughness: 0.93,
        metalness: 0.0,
      });
      applyMaps(mat, {
        map: cloneTextureWithRepeat(soilMaps.map, 2, 12),
        normalMap: cloneTextureWithRepeat(soilMaps.normalMap, 2, 12),
        roughnessMap: cloneTextureWithRepeat(soilMaps.roughnessMap, 2, 12),
      }, { normalScale: 0.85 });
      obj.material = mat;
    } else if (partName === 'Concrete_Footings') {
      const mat = new THREE.MeshStandardMaterial({
        color: '#dcd8d0',
        roughness: 0.9,
        metalness: 0.04,
      });
      applyMaps(mat, concreteMaps, { normalScale: 0.85 });
      obj.material = mat;
    } else if (
      partName === 'CHS_Hoops' ||
      partName === 'Purlins' ||
      partName === 'Roll_Up_Tube' ||
      partName === 'Manual_Crank' ||
      partName === 'Entry_Door' ||
      partName === 'Locking_Channels'
    ) {
      const mat = new THREE.MeshStandardMaterial({
        color: partName === 'Locking_Channels' ? '#b8c0c8' : '#d6dde4',
        metalness: 0.86,
        roughness: 0.32,
      });
      applyMaps(mat, steelMaps, { normalScale: 0.45 });
      obj.material = mat;
    } else if (partName === 'Poly_Film') {
      const mat = new THREE.MeshPhysicalMaterial({
        color: '#f8fafc',
        transmission: 0.78,
        opacity: 1.0,
        transparent: true,
        roughness: 0.24,
        metalness: 0.0,
        ior: 1.49,
        thickness: 0.015,
        clearcoat: 0.35,
        clearcoatRoughness: 0.16,
        side: THREE.DoubleSide,
        depthWrite: false,
      });
      applyMaps(mat, plasticMaps, { useColor: false, normalScale: 0.35 });
      obj.material = mat;
      obj.renderOrder = 3;
    } else if (partName === 'Side_Vent_Mesh') {
      const mat = new THREE.MeshStandardMaterial({
        color: '#252b33',
        alphaMap: insectMaps.alphaMap,
        bumpMap: insectMaps.bumpMap,
        bumpScale: 0.004,
        alphaTest: 0.25,
        transparent: true,
        opacity: 0.96,
        roughness: 0.74,
        metalness: 0.04,
        side: THREE.DoubleSide,
      });
      obj.material = mat;
      obj.renderOrder = 2;
    }

    const m = obj.material;
    if (m && !originalMaterials.has(obj)) {
      originalMaterials.set(obj, {
        color: m.color ? m.color.clone() : new THREE.Color(0xffffff),
        map: m.map ?? null,
        metalness: m.metalness ?? 0,
        roughness: m.roughness ?? 0.5,
        transmission: m.transmission ?? 0,
        opacity: m.opacity ?? 1,
      });
    }
  });

  function setColorCodeMode(enabled) {
    gltfRoot.traverse((obj) => {
      if (!obj.isMesh) return;
      const partName = obj.userData.partName || obj.name;
      const spec = COMPONENTS_DATA[partName];
      const base = originalMaterials.get(obj);
      const mat = obj.material;
      if (!spec || !base || !mat) return;

      if (!enabled) {
        mat.color.copy(base.color);
        mat.map = base.map;
        if ('metalness' in mat) mat.metalness = base.metalness;
        if ('roughness' in mat) mat.roughness = base.roughness;
        if ('transmission' in mat) mat.transmission = base.transmission;
        mat.opacity = base.opacity;
        mat.needsUpdate = true;
        return;
      }

      mat.color.set(spec.diagramHex);
      if (partName === 'Poly_Film') {
        mat.transmission = 0.14;
        mat.opacity = 0.36;
        mat.roughness = 0.24;
      } else if (partName === 'Side_Vent_Mesh') {
        mat.roughness = 0.55;
        mat.opacity = 0.98;
      } else {
        mat.map = null;
        if ('metalness' in mat) mat.metalness = partName === 'Concrete_Footings' || partName === 'Soil_Bed' ? 0.08 : 0.42;
        if ('roughness' in mat) mat.roughness = partName === 'Concrete_Footings' || partName === 'Soil_Bed' ? 0.85 : 0.34;
      }
      mat.needsUpdate = true;
    });
  }

  return { setColorCodeMode };
}
