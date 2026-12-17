import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';

function createRng(seed = 2026) {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

function smoothstep(edge0, edge1, x) {
  const t = Math.max(0, Math.min(1, (x - edge0) / (edge1 - edge0)));
  return t * t * (3 - 2 * t);
}

/**
 * Analytical terrain elevation matching the Blender terrain formula
 * (pad blended smoothly outside |x| > 2.6, |z| > 13.0 across [-90, 90]).
 */
export function getAnalyticalTerrainHeight(x, z) {
  const dx = Math.max(0, Math.abs(x) - 2.6);
  const dz = Math.max(0, Math.abs(z) - 13.0);
  const dist = Math.hypot(dx, dz);
  const blend = smoothstep(0.0, 6.5, dist);

  const wave =
    0.22 * Math.sin(x * 0.08 + 0.5) * Math.cos(z * 0.07 - 0.3) +
    0.12 * Math.sin((x - z) * 0.13);
  const radial = Math.hypot(x * 0.9, z * 0.72);
  const hillMask = smoothstep(28.0, 78.0, radial);
  const hill = Math.max(
    0,
    2.2 + 1.8 * Math.sin(x * 0.045 + 0.8) + 1.4 * Math.cos(z * 0.04 - 0.6)
  );

  return blend * (wave + hillMask * hill);
}

/**
 * Probes candidate glTF/GLB URLs via HEAD (checking non-HTML response) and loads the first valid model.
 */
async function loadFirstValidGltf(loader, candidateUrls) {
  for (const url of candidateUrls) {
    try {
      const res = await fetch(url, { method: 'HEAD' });
      const ct = res.headers.get('content-type') || '';
      if (!res.ok || ct.includes('text/html')) continue;

      const gltf = await new Promise((resolve, reject) => {
        loader.load(url, resolve, undefined, reject);
      });
      return gltf;
    } catch {
      // Skip missing or unreadable candidate gracefully
    }
  }
  return null;
}

/**
 * Extracts recentered-XZ, Y-grounded mesh primitives from a loaded glTF scene.
 */
function extractCenteredVariants(gltfScene, preferSmallest = false) {
  const variants = [];
  gltfScene.traverse((obj) => {
    if (!obj.isMesh || !obj.geometry) return;
    const geom = obj.geometry.clone();
    geom.computeBoundingBox();
    const bb = geom.boundingBox;
    if (!bb) return;

    const cx = (bb.min.x + bb.max.x) * 0.5;
    const cz = (bb.min.z + bb.max.z) * 0.5;
    const minY = bb.min.y;
    geom.translate(-cx, -minY, -cz);

    const posAttr = geom.getAttribute('position');
    const vertCount = posAttr ? posAttr.count : 0;

    const mat = Array.isArray(obj.material) ? obj.material[0].clone() : obj.material.clone();
    mat.side = THREE.DoubleSide;
    if (mat.alphaMap || mat.map) {
      mat.alphaTest = Math.max(mat.alphaTest || 0, 0.28);
    }

    variants.push({ geometry: geom, material: mat, vertCount, name: obj.name });
  });

  if (preferSmallest && variants.length > 1) {
    variants.sort((a, b) => a.vertCount - b.vertCount);
  }
  return variants;
}

/**
 * Builds a high-detail branching highland tree (tapered curved trunk + spreading
 * limbs + multi-cluster organic botanical leaf foliage using real scanned foliage
 * textures from didelta_spinosa so lighting, normal maps, and color match seamlessly).
 */
function createHighlandTreeModel(leafSourceMaterial) {
  const rand = createRng(9911);

  // Merge trunk & branches into one BufferGeometry, leaf clusters into another
  const woodGeoms = [];
  const leafGeoms = [];

  function pushTaperedSegment(p1, p2, r1, r2, radialSegs = 7) {
    const dir = new THREE.Vector3().subVectors(p2, p1);
    const len = dir.length();
    if (len < 0.01) return;
    const geom = new THREE.CylinderGeometry(r2, r1, len, radialSegs, 1, false);
    const mid = new THREE.Vector3().addVectors(p1, p2).multiplyScalar(0.5);
    const quat = new THREE.Quaternion().setFromUnitVectors(
      new THREE.Vector3(0, 1, 0),
      dir.clone().normalize()
    );
    const mat = new THREE.Matrix4().compose(mid, quat, new THREE.Vector3(1, 1, 1));
    geom.applyMatrix4(mat);
    woodGeoms.push(geom);
  }

  // Curved multi-segment main trunk (~3.2 m to crown fork)
  const trunkPts = [
    new THREE.Vector3(0, -0.05, 0),
    new THREE.Vector3(0.06, 0.9, -0.03),
    new THREE.Vector3(0.12, 1.9, 0.04),
    new THREE.Vector3(0.06, 2.85, 0.06),
  ];
  const trunkRadii = [0.22, 0.17, 0.13, 0.095];
  for (let i = 0; i < trunkPts.length - 1; i++) {
    pushTaperedSegment(trunkPts[i], trunkPts[i + 1], trunkRadii[i], trunkRadii[i + 1], 8);
  }

  // Spreading primary + secondary limbs
  const limbCount = 7;
  const crownTips = [];
  for (let i = 0; i < limbCount; i++) {
    const ang = (i / limbCount) * Math.PI * 2 + (rand() - 0.5) * 0.32;
    const reach = 1.65 + rand() * 1.15;
    const forkH = 2.25 + rand() * 0.65;
    const tipH = 3.55 + rand() * 0.95;

    const pStart = new THREE.Vector3(0.08, forkH, 0.04);
    const pMid = new THREE.Vector3(
      Math.cos(ang) * reach * 0.52,
      (forkH + tipH) * 0.52,
      Math.sin(ang) * reach * 0.52
    );
    const pEnd = new THREE.Vector3(Math.cos(ang) * reach, tipH, Math.sin(ang) * reach);

    pushTaperedSegment(pStart, pMid, 0.082, 0.052, 6);
    pushTaperedSegment(pMid, pEnd, 0.052, 0.025, 5);
    crownTips.push(pEnd);

    // Secondary forked sub-branch
    const subAng = ang + (rand() < 0.5 ? 0.45 : -0.45);
    const pSub = new THREE.Vector3(
      Math.cos(subAng) * (reach * 0.92),
      tipH + 0.32,
      Math.sin(subAng) * (reach * 0.92)
    );
    pushTaperedSegment(pMid, pSub, 0.042, 0.018, 5);
    crownTips.push(pSub);
  }

  // Central upper crown leader
  const topLeader = new THREE.Vector3(0.04, 4.45, -0.02);
  pushTaperedSegment(trunkPts[3], topLeader, 0.085, 0.028, 6);
  crownTips.push(topLeader);

  // Build crossed botanical foliage spray cards at every branch tip
  const baseCard = new THREE.PlaneGeometry(1.1, 0.78, 2, 2);
  // Gently cup the card for natural 3D volume
  const bPos = baseCard.attributes.position;
  for (let k = 0; k < bPos.count; k++) {
    const px = bPos.getX(k);
    const py = bPos.getY(k);
    bPos.setZ(k, -0.14 * (px * px + py * py));
  }
  baseCard.computeVertexNormals();

  crownTips.forEach((tip) => {
    const spraysPerTip = 8;
    for (let s = 0; s < spraysPerTip; s++) {
      const card = baseCard.clone();
      const offset = new THREE.Vector3(
        (rand() - 0.5) * 1.15,
        (rand() - 0.35) * 0.55,
        (rand() - 0.5) * 1.15
      );
      const pos = tip.clone().add(offset);
      const euler = new THREE.Euler(
        (rand() - 0.5) * 1.05,
        rand() * Math.PI * 2,
        (rand() - 0.5) * 0.95
      );
      const scl = 0.72 + rand() * 0.65;
      const mat = new THREE.Matrix4().compose(
        pos,
        new THREE.Quaternion().setFromEuler(euler),
        new THREE.Vector3(scl, scl * 0.9, scl)
      );
      card.applyMatrix4(mat);
      leafGeoms.push(card);
    }
  });

  function mergeGeoms(geoms) {
    let totalVerts = 0;
    let totalIdx = 0;
    geoms.forEach((g) => {
      totalVerts += g.attributes.position.count;
      totalIdx += g.index ? g.index.count : g.attributes.position.count;
    });
    const pos = new Float32Array(totalVerts * 3);
    const norm = new Float32Array(totalVerts * 3);
    const uv = new Float32Array(totalVerts * 2);
    const idx = new Uint32Array(totalIdx);

    let vOff = 0;
    let iOff = 0;
    geoms.forEach((g) => {
      const p = g.attributes.position;
      const n = g.attributes.normal;
      const u = g.attributes.uv;
      pos.set(p.array, vOff * 3);
      if (n) norm.set(n.array, vOff * 3);
      if (u) uv.set(u.array, vOff * 2);

      if (g.index) {
        const gIdx = g.index.array;
        for (let k = 0; k < gIdx.length; k++) {
          idx[iOff + k] = gIdx[k] + vOff;
        }
        iOff += gIdx.length;
      } else {
        for (let k = 0; k < p.count; k++) {
          idx[iOff + k] = vOff + k;
        }
        iOff += p.count;
      }
      vOff += p.count;
      g.dispose();
    });

    const merged = new THREE.BufferGeometry();
    merged.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    merged.setAttribute('normal', new THREE.BufferAttribute(norm, 3));
    merged.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
    merged.setIndex(new THREE.BufferAttribute(idx, 1));
    return merged;
  }

  const trunkGeometry = mergeGeoms(woodGeoms);
  const leafGeometry = mergeGeoms(leafGeoms);

  const barkCanvas = document.createElement('canvas');
  barkCanvas.width = 128;
  barkCanvas.height = 256;
  const bCtx = barkCanvas.getContext('2d');
  bCtx.fillStyle = '#5c4939';
  bCtx.fillRect(0, 0, 128, 256);
  const bRand = createRng(3311);
  for (let i = 0; i < 240; i++) {
    const bx = bRand() * 128;
    const by = bRand() * 256;
    const bh = 18 + bRand() * 44;
    const bw = 1 + bRand() * 3;
    bCtx.fillStyle =
      bRand() > 0.5 ? 'rgba(42, 31, 22, 0.45)' : 'rgba(116, 94, 74, 0.35)';
    bCtx.fillRect(bx, by, bw, bh);
  }
  const barkTex = new THREE.CanvasTexture(barkCanvas);
  barkTex.wrapS = THREE.RepeatWrapping;
  barkTex.wrapT = THREE.RepeatWrapping;
  barkTex.colorSpace = THREE.SRGBColorSpace;

  const barkMat = new THREE.MeshStandardMaterial({
    map: barkTex,
    bumpMap: barkTex,
    bumpScale: 0.025,
    roughness: 0.94,
    metalness: 0.02,
  });

  // Procedural leafy alpha-cutout canopy texture combined with scanned foliage color
  const leafCanvas = document.createElement('canvas');
  leafCanvas.width = leafCanvas.height = 256;
  const ctx = leafCanvas.getContext('2d');
  ctx.clearRect(0, 0, 256, 256);
  const lRand = createRng(5522);
  for (let i = 0; i < 62; i++) {
    const lx = 34 + lRand() * 188;
    const ly = 34 + lRand() * 188;
    const rx = 14 + lRand() * 18;
    const ry = 7 + lRand() * 9;
    const rot = lRand() * Math.PI;
    ctx.save();
    ctx.translate(lx, ly);
    ctx.rotate(rot);
    ctx.fillStyle = `rgb(${Math.floor(55 + lRand() * 45)}, ${Math.floor(88 + lRand() * 52)}, ${Math.floor(38 + lRand() * 28)})`;
    ctx.beginPath();
    ctx.ellipse(0, 0, rx, ry, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }
  const canopyTex = new THREE.CanvasTexture(leafCanvas);
  canopyTex.colorSpace = THREE.SRGBColorSpace;

  const leafMat = new THREE.MeshStandardMaterial({
    map: canopyTex,
    normalMap: leafSourceMaterial?.normalMap ?? null,
    alphaTest: 0.35,
    side: THREE.DoubleSide,
    roughness: 0.82,
    metalness: 0.0,
  });

  return { trunkGeometry, barkMat, leafGeometry, leafMat };
}

/**
 * Loads real 3D grass & shrub glTF assets from `/models/foliage/` (and `/models/foilage/`)
 * and scatters naturally spaced grass clumps, varied shrubs, and great highland trees
 * across `Farm_Terrain`, keeping the greenhouse pad and front dirt path completely clear.
 */
export async function scatterRealFoliage({ scene, farmTerrainMesh, dirtPathMesh }) {
  const loader = new GLTFLoader();
  const foliageGroup = new THREE.Group();
  foliageGroup.name = 'realFoliageInstanced';

  const treeUrls = [
    '/models/foliage/trees/didelta_spinosa_2k.gltf',
    '/models/foliage/trees/tree.glb',
    '/models/foliage/trees/shrub.glb',
    '/models/foliage/tree.glb',
    '/models/foilage/trees/didelta_spinosa_2k.gltf',
  ];

  const treeGltf = await loadFirstValidGltf(loader, treeUrls);

  const raycaster = new THREE.Raycaster();
  const downVec = new THREE.Vector3(0, -1, 0);
  const originVec = new THREE.Vector3();

  if (farmTerrainMesh) {
    farmTerrainMesh.updateMatrixWorld(true);
  }

  let dirtBounds = null;
  if (dirtPathMesh) {
    dirtBounds = new THREE.Box3().setFromObject(dirtPathMesh);
    dirtBounds.expandByVector(new THREE.Vector3(0.45, 5, 0.5));
  }

  function getTerrainHeight(x, z) {
    if (farmTerrainMesh) {
      originVec.set(x, 30, z);
      raycaster.set(originVec, downVec);
      const hits = raycaster.intersectObject(farmTerrainMesh, false);
      if (hits.length > 0) {
        return hits[0].point.y;
      }
    }
    return getAnalyticalTerrainHeight(x, z);
  }

  function isExcluded(x, z, extraMargin = 0) {
    if (Math.abs(x) < 2.35 + extraMargin && Math.abs(z) < 12.9 + extraMargin) {
      return true;
    }
    if (Math.abs(x) < 1.35 + extraMargin && Math.abs(z) >= 12.2 && Math.abs(z) <= 29.0) {
      return true;
    }
    if (
      dirtBounds &&
      x >= dirtBounds.min.x - extraMargin &&
      x <= dirtBounds.max.x + extraMargin &&
      z >= dirtBounds.min.z - extraMargin &&
      z <= dirtBounds.max.z + extraMargin
    ) {
      return true;
    }
    return false;
  }

  /**
   * Checks minimum Poisson-disk spacing against previously placed positions.
   */
  function hasMinSpacing(x, z, placedList, minSpacing) {
    const minSq = minSpacing * minSpacing;
    for (let i = 0; i < placedList.length; i++) {
      const dx = x - placedList[i].x;
      const dz = z - placedList[i].z;
      if (dx * dx + dz * dz < minSq) return false;
    }
    return true;
  }

  const rand = createRng(4096);
  const dummy = new THREE.Object3D();
  const dynamicLayers = [];

  // 1. Real Scanned Shrubs / Bushes (varied sizes across field, Poisson-spaced)
  const placedWoody = []; // shared spacing list for shrubs + trees so they never overlap
  let leafSourceMaterial = null;

  if (treeGltf) {
    const shrubVariants = extractCenteredVariants(treeGltf.scene, true);
    leafSourceMaterial = shrubVariants[0]?.material ?? null;
    const chosen = shrubVariants.slice(0, Math.min(2, shrubVariants.length));
    const totalShrubs = 40;
    const perVariant = Math.floor(totalShrubs / Math.max(1, chosen.length));

    chosen.forEach((variant, vIdx) => {
      const count = vIdx === 0 ? totalShrubs - perVariant * (chosen.length - 1) : perVariant;
      if (count <= 0) return;

      const inst = new THREE.InstancedMesh(variant.geometry, variant.material, count);
      inst.name = `shrub_instanced_${vIdx}`;
      inst.castShadow = true;
      inst.receiveShadow = true;

      const records = [];
      let placed = 0;
      let attempts = 0;
      while (placed < count && attempts < count * 30) {
        attempts++;
        const angle = rand() * Math.PI * 2;
        const radius = 8.5 + rand() * 44.0;
        const tx = Math.cos(angle) * radius;
        const tz = Math.sin(angle) * radius;

        if (isExcluded(tx, tz, 3.0)) continue;
        if (tz < -12.0 && Math.abs(tx) < 5.5 && tz > -28.0) continue;
        if (!hasMinSpacing(tx, tz, placedWoody, 4.5)) continue;

        const ty = getTerrainHeight(tx, tz);
        // Varied shrub scales: small 0.7x bushes to tall 2.2x wild shrubs
        const s = 0.7 + Math.pow(rand(), 1.2) * 1.5;
        dummy.position.set(tx, ty - 0.04, tz);
        dummy.rotation.set((rand() - 0.5) * 0.1, rand() * Math.PI * 2, (rand() - 0.5) * 0.1);
        dummy.scale.set(s, s * (0.9 + rand() * 0.3), s);
        dummy.updateMatrix();
        inst.setMatrixAt(placed, dummy.matrix);
        records.push({ x: tx, z: tz, matrix: dummy.matrix.clone() });
        placedWoody.push({ x: tx, z: tz, r: 2.2 * s });
        placed++;
      }

      inst.count = placed;
      inst.instanceMatrix.needsUpdate = true;
      foliageGroup.add(inst);
      dynamicLayers.push({ inst, records, margin: 0.9 });
    });
  }

  // 3. Great & Medium Highland Trees (varying from 3.5 m young trees up to 10 m great trees)
  const treeModel = createHighlandTreeModel(leafSourceMaterial);
  const treeCount = 46;
  const trunkInst = new THREE.InstancedMesh(treeModel.trunkGeometry, treeModel.barkMat, treeCount);
  const leafInst = new THREE.InstancedMesh(treeModel.leafGeometry, treeModel.leafMat, treeCount);
  trunkInst.name = 'highland_trees_trunks';
  leafInst.name = 'highland_trees_canopies';
  trunkInst.castShadow = true;
  trunkInst.receiveShadow = true;
  leafInst.castShadow = true;
  leafInst.receiveShadow = true;

  const treeColor = new THREE.Color();
  const treeRecords = [];
  let tPlaced = 0;
  let tAttempts = 0;

  while (tPlaced < treeCount && tAttempts < treeCount * 40) {
    tAttempts++;
    const angle = rand() * Math.PI * 2;
    const radius = 16.0 + rand() * 62.0;
    const tx = Math.cos(angle) * radius;
    const tz = Math.sin(angle) * radius;

    if (isExcluded(tx, tz, 6.0)) continue;
    // Keep front-center overview camera corridor open while framing left/right & rear horizon
    if (tz < -12.0 && Math.abs(tx) < 12.0 && tz > -36.0) continue;

    // Mix of medium saplings (0.85x), full trees (1.35x), and great landmark trees (1.85x–2.35x)
    const sizeTier = rand();
    const s =
      sizeTier > 0.72
        ? 1.75 + rand() * 0.65 // Great trees (~8–10.5 m tall)
        : sizeTier > 0.30
          ? 1.15 + rand() * 0.45 // Medium mature trees (~5–7 m tall)
          : 0.78 + rand() * 0.32; // Younger smaller trees (~3.5–4.8 m tall)

    const minSpacing = 6.5 + s * 2.8;
    if (!hasMinSpacing(tx, tz, placedWoody, minSpacing)) continue;

    const ty = getTerrainHeight(tx, tz);
    dummy.position.set(tx, ty - 0.08, tz);
    dummy.rotation.set((rand() - 0.5) * 0.06, rand() * Math.PI * 2, (rand() - 0.5) * 0.06);
    dummy.scale.set(s * (0.9 + rand() * 0.2), s, s * (0.9 + rand() * 0.2));
    dummy.updateMatrix();

    trunkInst.setMatrixAt(tPlaced, dummy.matrix);
    leafInst.setMatrixAt(tPlaced, dummy.matrix);
    treeRecords.push({ x: tx, z: tz, matrix: dummy.matrix.clone() });

    treeColor.setHSL(0.24 + (rand() - 0.5) * 0.04, 0.28 + rand() * 0.1, 0.45 + rand() * 0.15);
    leafInst.setColorAt(tPlaced, treeColor);

    placedWoody.push({ x: tx, z: tz, r: 3.0 * s });
    tPlaced++;
  }

  trunkInst.count = tPlaced;
  leafInst.count = tPlaced;
  trunkInst.instanceMatrix.needsUpdate = true;
  leafInst.instanceMatrix.needsUpdate = true;
  if (leafInst.instanceColor) leafInst.instanceColor.needsUpdate = true;

  foliageGroup.add(trunkInst, leafInst);
  dynamicLayers.push({ inst: trunkInst, records: treeRecords, margin: 2.2 });
  dynamicLayers.push({ inst: leafInst, records: treeRecords, margin: 2.2 });

  const zeroMatrix = new THREE.Matrix4().makeScale(0, 0, 0);

  function updateGreenhouseFootprint(halfW, halfL) {
    dynamicLayers.forEach(({ inst, records, margin }) => {
      const limX = halfW + margin;
      const limZ = halfL + margin;
      for (let i = 0; i < records.length; i++) {
        const r = records[i];
        const inside = Math.abs(r.x) < limX && Math.abs(r.z) < limZ;
        inst.setMatrixAt(i, inside ? zeroMatrix : r.matrix);
      }
      inst.instanceMatrix.needsUpdate = true;
    });
  }

  scene.add(foliageGroup);
  return {
    foliageGroup,
    getTerrainHeight,
    updateGreenhouseFootprint,
    setVisible: (visible) => {
      foliageGroup.visible = Boolean(visible);
    },
  };
}
