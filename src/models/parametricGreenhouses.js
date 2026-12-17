import * as THREE from 'three';
import { COMPONENTS_DATA } from '../data/componentsData.js';
import {
  cloneTextureWithRepeat,
  createInsectMeshMaps,
  loadPbrSet,
} from '../materials/pbrLoader.js';

class SemicircleCurve extends THREE.Curve {
  constructor(radius = 2.0) {
    super();
    this.radius = radius;
  }

  getPoint(t, optionalTarget = new THREE.Vector3()) {
    const theta = t * Math.PI;
    return optionalTarget.set(
      this.radius * Math.cos(theta),
      this.radius * Math.sin(theta),
      0
    );
  }
}

/**
 * Loads the scanned 2K PBR texture sets once and returns a factory for
 * parametric 3D greenhouse assemblies (Model 2: Semicircular Arch & Model 1: Rectangular Prism).
 */
export async function createParametricGreenhouseFactory() {
  const [soilMaps, concreteMaps, steelMaps, plasticMaps] = await Promise.all([
    loadPbrSet('soil', 4, 18, true),
    loadPbrSet('concrete', 1, 1, true),
    loadPbrSet('steel', 4, 1, true),
    loadPbrSet('plastic', 10, 4, true),
  ]);
  const insectMaps = createInsectMeshMaps();

  function makeMaterials() {
    const apply = (mat, maps, useColor = true, normalScale = 0.7) => {
      if (maps.map && useColor) mat.map = maps.map;
      if (maps.normalMap) {
        mat.normalMap = maps.normalMap;
        mat.normalScale = new THREE.Vector2(normalScale, normalScale);
      }
      if (maps.roughnessMap) mat.roughnessMap = maps.roughnessMap;
      mat.needsUpdate = true;
      return mat;
    };

    const mats = {
      steel: apply(
        new THREE.MeshStandardMaterial({
          color: '#d6dde4',
          metalness: 0.86,
          roughness: 0.32,
        }),
        steelMaps,
        true,
        0.45
      ),
      locking: apply(
        new THREE.MeshStandardMaterial({
          color: '#b8c0c8',
          metalness: 0.84,
          roughness: 0.34,
        }),
        steelMaps,
        true,
        0.4
      ),
      door: apply(
        new THREE.MeshStandardMaterial({
          color: '#d4dce4',
          metalness: 0.85,
          roughness: 0.33,
        }),
        steelMaps,
        true,
        0.45
      ),
      film: apply(
        new THREE.MeshPhysicalMaterial({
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
        }),
        plasticMaps,
        false,
        0.35
      ),
      mesh: new THREE.MeshStandardMaterial({
        color: '#252b33',
        alphaMap: cloneTextureWithRepeat(insectMaps.alphaMap, 40, 2),
        bumpMap: cloneTextureWithRepeat(insectMaps.bumpMap, 40, 2),
        bumpScale: 0.004,
        alphaTest: 0.25,
        transparent: true,
        opacity: 0.96,
        roughness: 0.74,
        metalness: 0.04,
        side: THREE.DoubleSide,
      }),
      concrete: apply(
        new THREE.MeshStandardMaterial({
          color: '#dcd8d0',
          roughness: 0.9,
          metalness: 0.04,
        }),
        concreteMaps,
        true,
        0.85
      ),
      soil: apply(
        new THREE.MeshStandardMaterial({
          color: '#9c8974',
          roughness: 0.95,
          metalness: 0.0,
        }),
        soilMaps,
        true,
        1.0
      ),
    };

    const snapshot = new Map();
    Object.entries(mats).forEach(([k, m]) => {
      snapshot.set(k, {
        color: m.color.clone(),
        map: m.map ?? null,
        metalness: m.metalness ?? 0,
        roughness: m.roughness ?? 0.5,
        transmission: m.transmission ?? 0,
        opacity: m.opacity ?? 1,
      });
    });

    return { mats, snapshot };
  }

  function createPipeBetween(p1, p2, radius, mat) {
    const dir = new THREE.Vector3().subVectors(p2, p1);
    const len = dir.length();
    const geo = new THREE.CylinderGeometry(radius, radius, len, 8);
    const mesh = new THREE.Mesh(geo, mat);
    mesh.position.copy(p1).addScaledVector(dir, 0.5);
    mesh.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir.normalize());
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    return mesh;
  }

  /**
   * Builds Model 2: Parametric Full Semicircular Arch Greenhouse for any (radius, length).
   */
  function buildSemicircular({ radius = 2.0, length = 25.0 }) {
    const r = Math.max(1.2, radius);
    const L = Math.max(4.0, length);
    const halfL = L / 2;
    const hoopCount = Math.max(2, Math.round(L / 1.25) + 1);
    const spacing = L / (hoopCount - 1);

    const { mats, snapshot } = makeMaterials();
    const root = new THREE.Group();
    root.name = 'parametricSemicircularGreenhouse';

    const componentMeshes = new Map();
    Object.keys(COMPONENTS_DATA).forEach((id) => componentMeshes.set(id, []));

    const register = (mesh, partName) => {
      mesh.userData.partName = partName;
      componentMeshes.get(partName)?.push(mesh);
      return mesh;
    };

    // 1. CHS_Hoops + Front/Rear Mullions
    const hoopGeo = new THREE.TubeGeometry(new SemicircleCurve(r), 56, 0.019, 10, false);
    for (let i = 0; i < hoopCount; i++) {
      const z = -halfL + i * spacing;
      const hoop = new THREE.Mesh(hoopGeo, mats.steel);
      hoop.position.z = z;
      hoop.castShadow = true;
      hoop.receiveShadow = true;
      root.add(register(hoop, 'CHS_Hoops'));
    }

    const doorW = Math.min(0.9, r * 0.8);
    const halfDoor = doorW / 2;
    const jambTopY = Math.sqrt(Math.max(0.1, r * r - halfDoor * halfDoor));
    const doorClearH = Math.min(1.94, jambTopY - 0.02);
    const ventBottomY = 0.05;
    const ventTopY = Math.min(0.85, r * 0.48);
    const ventEdgeX = Math.sqrt(Math.max(0.05, r * r - ventTopY * ventTopY));

    const mullions = [
      [new THREE.Vector3(-halfDoor, 0, -halfL), new THREE.Vector3(-halfDoor, jambTopY, -halfL)],
      [new THREE.Vector3(halfDoor, 0, -halfL), new THREE.Vector3(halfDoor, jambTopY, -halfL)],
      [new THREE.Vector3(-halfDoor, doorClearH, -halfL), new THREE.Vector3(halfDoor, doorClearH, -halfL)],
      [new THREE.Vector3(-ventEdgeX, ventTopY, -halfL), new THREE.Vector3(-halfDoor, ventTopY, -halfL)],
      [new THREE.Vector3(halfDoor, ventTopY, -halfL), new THREE.Vector3(ventEdgeX, ventTopY, -halfL)],
      [new THREE.Vector3(0, 0, halfL), new THREE.Vector3(0, r, halfL)],
      [new THREE.Vector3(-ventEdgeX, ventTopY, halfL), new THREE.Vector3(ventEdgeX, ventTopY, halfL)],
    ];
    mullions.forEach(([a, b]) => {
      root.add(register(createPipeBetween(a, b, 0.016, mats.steel), 'CHS_Hoops'));
    });

    // 2. Purlins (5 continuous runs along inner arch curve)
    const purlinR = r - 0.032;
    const purlinGeo = new THREE.CylinderGeometry(0.0125, 0.0125, L, 10);
    [35, 65, 90, 115, 145].forEach((deg) => {
      const rad = THREE.MathUtils.degToRad(deg);
      const purlin = new THREE.Mesh(purlinGeo, mats.steel);
      purlin.rotation.x = Math.PI / 2;
      purlin.position.set(purlinR * Math.cos(rad), purlinR * Math.sin(rad), 0);
      purlin.castShadow = true;
      root.add(register(purlin, 'Purlins'));
    });

    // 3. Poly_Film (upper roof shell + front/rear gables with door cutout + bay tension sag)
    const filmGroup = new THREE.Group();
    filmGroup.name = 'Poly_Film';
    const filmR = r + 0.02;
    const thetaVentTop = Math.asin(ventTopY / r);
    const shellGeo = new THREE.CylinderGeometry(
      filmR,
      filmR,
      L,
      56,
      Math.max(40, hoopCount * 4),
      true,
      -Math.PI / 2 + thetaVentTop,
      Math.PI - 2 * thetaVentTop
    );
    shellGeo.rotateX(-Math.PI / 2);
    const fPos = shellGeo.attributes.position;
    for (let i = 0; i < fPos.count; i++) {
      const vx = fPos.getX(i);
      const vy = fPos.getY(i);
      const vz = fPos.getZ(i);
      const bayPhase = (((vz + halfL) / spacing) % 1 + 1) % 1;
      const slack = Math.sin(bayPhase * Math.PI);
      const disp = -0.008 * slack + 0.0025 * slack * Math.sin(vz * 2.4 + Math.atan2(vy, vx) * 6);
      const radLen = Math.hypot(vx, vy);
      if (radLen > 0.01) {
        const sc = (radLen + disp) / radLen;
        fPos.setX(i, vx * sc);
        fPos.setY(i, vy * sc);
      }
    }
    shellGeo.computeVertexNormals();
    const shellMesh = new THREE.Mesh(shellGeo, mats.film);
    shellMesh.renderOrder = 3;
    filmGroup.add(register(shellMesh, 'Poly_Film'));

    const rearWall = new THREE.Mesh(new THREE.CircleGeometry(filmR, 48, 0, Math.PI), mats.film);
    rearWall.position.z = halfL + 0.004;
    rearWall.renderOrder = 3;
    filmGroup.add(register(rearWall, 'Poly_Film'));

    const frontShape = new THREE.Shape();
    frontShape.moveTo(halfDoor, 0);
    frontShape.lineTo(filmR, 0);
    frontShape.absarc(0, 0, filmR, 0, Math.PI, false);
    frontShape.lineTo(-halfDoor, 0);
    frontShape.lineTo(-halfDoor, doorClearH);
    frontShape.lineTo(halfDoor, doorClearH);
    frontShape.closePath();
    const frontWall = new THREE.Mesh(new THREE.ShapeGeometry(frontShape, 48), mats.film);
    frontWall.position.z = -halfL - 0.004;
    frontWall.renderOrder = 3;
    filmGroup.add(register(frontWall, 'Poly_Film'));
    root.add(filmGroup);

    // 4. Locking_Channels
    const thetaVentBot = Math.asin(ventBottomY / r);
    const railGeo = new THREE.BoxGeometry(0.024, 0.024, L + 0.04);
    [-1, 1].forEach((side) => {
      const baseRail = new THREE.Mesh(railGeo, mats.locking);
      baseRail.position.set(side * (r + 0.022) * Math.cos(thetaVentBot), ventBottomY, 0);
      root.add(register(baseRail, 'Locking_Channels'));

      const topRail = new THREE.Mesh(railGeo, mats.locking);
      topRail.position.set(side * (r + 0.022) * Math.cos(thetaVentTop), ventTopY, 0);
      topRail.rotation.z = -side * (Math.PI / 2 - thetaVentTop);
      root.add(register(topRail, 'Locking_Channels'));
    });

    const rimGeo = new THREE.TubeGeometry(new SemicircleCurve(r + 0.024), 48, 0.012, 8, false);
    [-halfL - 0.01, halfL + 0.01].forEach((rz) => {
      const rim = new THREE.Mesh(rimGeo, mats.locking);
      rim.position.z = rz;
      root.add(register(rim, 'Locking_Channels'));
    });

    // 5. Side_Vent_Mesh + Roll_Up_Tube + Manual_Crank
    const ventGroup = new THREE.Group();
    const rollGroup = new THREE.Group();
    rollGroup.position.y = ventBottomY + 0.02;
    const subTubes = [];
    const crankPivots = [];

    const tubeGeo = new THREE.CylinderGeometry(0.0125, 0.0125, L + 0.08, 10);
    const crankArmGeo = new THREE.BoxGeometry(0.22, 0.018, 0.018);
    const crankGripGeo = new THREE.CylinderGeometry(0.012, 0.012, 0.15, 8);

    const ARC_SEGS = 10;
    const ventSides = [];

    [-1, 1].forEach((side) => {
      const posArr = new Float32Array((ARC_SEGS + 1) * 2 * 3);
      const uvArr = new Float32Array((ARC_SEGS + 1) * 2 * 2);
      const idx = [];
      for (let i = 0; i < ARC_SEGS; i++) {
        const a = i * 2;
        idx.push(a, a + 1, a + 2, a + 1, a + 3, a + 2);
      }
      const cGeo = new THREE.BufferGeometry();
      cGeo.setAttribute('position', new THREE.BufferAttribute(posArr, 3));
      cGeo.setAttribute('uv', new THREE.BufferAttribute(uvArr, 2));
      cGeo.setIndex(idx);

      const cMesh = new THREE.Mesh(cGeo, mats.mesh);
      cMesh.renderOrder = 2;
      ventGroup.add(register(cMesh, 'Side_Vent_Mesh'));
      ventSides.push({ side, cMesh, cGeo });

      const tube = new THREE.Mesh(tubeGeo, mats.steel);
      tube.rotation.x = Math.PI / 2;
      tube.position.set(side * (r + 0.045) * Math.cos(thetaVentBot), 0, 0);
      tube.userData.sideSign = side;
      tube.castShadow = true;
      rollGroup.add(register(tube, 'Roll_Up_Tube'));
      subTubes.push(tube);

      const crankPivot = new THREE.Group();
      crankPivot.position.set(side * (r + 0.045), ventBottomY + 0.02, -halfL - 0.06);
      const arm = new THREE.Mesh(crankArmGeo, mats.steel);
      arm.position.set(side * 0.11, 0, 0);
      const grip = new THREE.Mesh(crankGripGeo, mats.steel);
      grip.rotation.x = Math.PI / 2;
      grip.position.set(side * 0.21, 0, -0.075);
      crankPivot.add(register(arm, 'Manual_Crank'), register(grip, 'Manual_Crank'));
      root.add(crankPivot);
      crankPivots.push({ pivot: crankPivot, side });
    });

    root.add(ventGroup, rollGroup);

    // 6. Entry_Door (left hinge pivot at (-halfDoor, 0, -halfL))
    const doorPivot = new THREE.Group();
    doorPivot.position.set(-halfDoor, 0, -halfL - 0.01);
    const shs = 0.036;
    const leafH = doorClearH - 0.015;
    const stileGeo = new THREE.BoxGeometry(shs, leafH, shs);
    const railDGeo = new THREE.BoxGeometry(doorW - shs * 2, shs, shs);

    const hStile = new THREE.Mesh(stileGeo, mats.door);
    hStile.position.set(shs / 2, leafH / 2 + 0.01, 0);
    const lStile = new THREE.Mesh(stileGeo, mats.door);
    lStile.position.set(doorW - shs / 2, leafH / 2 + 0.01, 0);
    const bRail = new THREE.Mesh(railDGeo, mats.door);
    bRail.position.set(doorW / 2, shs / 2 + 0.01, 0);
    const tRail = new THREE.Mesh(railDGeo, mats.door);
    tRail.position.set(doorW / 2, leafH - shs / 2 + 0.01, 0);
    const mRail = new THREE.Mesh(railDGeo, mats.door);
    mRail.position.set(doorW / 2, leafH * 0.5, 0);
    const infill = new THREE.Mesh(new THREE.PlaneGeometry(doorW - shs * 2, leafH - shs * 2), mats.film);
    infill.position.set(doorW / 2, leafH / 2 + 0.01, 0);
    infill.renderOrder = 3;

    [hStile, lStile, bRail, tRail, mRail, infill].forEach((m) => {
      m.castShadow = m !== infill;
      doorPivot.add(register(m, 'Entry_Door'));
    });
    root.add(doorPivot);

    // 7. Concrete_Footings
    const pierGeo = new THREE.BoxGeometry(0.22, 0.28, 0.22);
    const piers = new THREE.InstancedMesh(pierGeo, mats.concrete, hoopCount * 2);
    piers.castShadow = true;
    piers.receiveShadow = true;
    const dummy = new THREE.Object3D();
    let pIdx = 0;
    for (let i = 0; i < hoopCount; i++) {
      const z = -halfL + i * spacing;
      [-1, 1].forEach((side) => {
        dummy.position.set(side * r, -0.08, z);
        dummy.updateMatrix();
        piers.setMatrixAt(pIdx++, dummy.matrix);
      });
    }
    piers.instanceMatrix.needsUpdate = true;
    root.add(register(piers, 'Concrete_Footings'));

    // 8. Soil_Bed (sculpted longitudinal furrows inside 2r × L)
    const soilGeo = new THREE.PlaneGeometry(r * 2 - 0.08, L - 0.08, 32, 64);
    soilGeo.rotateX(-Math.PI / 2);
    const sPos = soilGeo.attributes.position;
    for (let i = 0; i < sPos.count; i++) {
      const sx = sPos.getX(i);
      const sz = sPos.getZ(i);
      const furrow = Math.cos((sx / r) * Math.PI * 3.5);
      sPos.setY(i, 0.012 + 0.02 * Math.max(-0.4, furrow) + 0.006 * Math.sin(sx * 9 + sz * 4));
    }
    soilGeo.computeVertexNormals();
    const soilMesh = new THREE.Mesh(soilGeo, mats.soil);
    soilMesh.receiveShadow = true;
    root.add(register(soilMesh, 'Soil_Bed'));

    function setDoorOpen(ratio) {
      doorPivot.rotation.y = THREE.MathUtils.degToRad(105) * THREE.MathUtils.clamp(ratio, 0, 1);
    }

    function setVentOpen(ratio) {
      const t = THREE.MathUtils.clamp(ratio, 0, 1);
      const thetaCur = thetaVentBot + t * (thetaVentTop - thetaVentBot);
      const spin = t * 6 * Math.PI * 2;
      const liftY = (r + 0.045) * Math.sin(thetaCur);

      rollGroup.position.y = liftY;
      subTubes.forEach((tube) => {
        const s = tube.userData.sideSign || 1;
        tube.position.x = s * (r + 0.045) * Math.cos(thetaCur);
        tube.rotation.y = s * spin;
      });
      crankPivots.forEach(({ pivot, side }) => {
        pivot.position.x = side * (r + 0.045) * Math.cos(thetaCur);
        pivot.position.y = liftY;
        pivot.rotation.z = side * spin;
      });

      ventSides.forEach(({ side, cMesh, cGeo }) => {
        if (t >= 0.995) {
          cMesh.visible = false;
          return;
        }
        cMesh.visible = true;
        const pos = cGeo.getAttribute('position');
        const uv = cGeo.getAttribute('uv');
        for (let i = 0; i <= ARC_SEGS; i++) {
          const theta = thetaCur + (i / ARC_SEGS) * (thetaVentTop - thetaCur);
          const x = side * (r + 0.018) * Math.cos(theta);
          const y = (r + 0.018) * Math.sin(theta);
          const vCoord = (thetaVentTop - theta) / (thetaVentTop - thetaVentBot);
          const idx = i * 2;
          pos.setXYZ(idx, x, y, -halfL);
          uv.setXY(idx, 0, vCoord);
          pos.setXYZ(idx + 1, x, y, halfL);
          uv.setXY(idx + 1, 1, vCoord);
        }
        pos.needsUpdate = true;
        uv.needsUpdate = true;
        cGeo.computeVertexNormals();
      });
    }

    function setFilmVisible(v) {
      filmGroup.visible = Boolean(v);
    }

    function setColorCodeMode(enabled) {
      root.traverse((obj) => {
        if (!obj.isMesh) return;
        const part = obj.userData.partName;
        const spec = COMPONENTS_DATA[part];
        if (!spec) return;
        const matKey =
          part === 'Poly_Film'
            ? 'film'
            : part === 'Side_Vent_Mesh'
              ? 'mesh'
              : part === 'Locking_Channels'
                ? 'locking'
                : part === 'Entry_Door' && obj.geometry.type === 'PlaneGeometry'
                  ? 'film'
                  : part === 'Entry_Door'
                    ? 'door'
                    : part === 'Concrete_Footings'
                      ? 'concrete'
                      : part === 'Soil_Bed'
                        ? 'soil'
                        : 'steel';
        const base = snapshot.get(matKey);
        const m = obj.material;
        if (!base || !m) return;
        if (!enabled) {
          m.color.copy(base.color);
          m.map = base.map;
          if ('metalness' in m) m.metalness = base.metalness;
          if ('roughness' in m) m.roughness = base.roughness;
          if ('transmission' in m) m.transmission = base.transmission;
          m.opacity = base.opacity;
        } else {
          m.color.set(spec.diagramHex);
          if (matKey === 'film') {
            m.transmission = 0.14;
            m.opacity = 0.36;
          } else if (matKey !== 'mesh') {
            m.map = null;
            if ('metalness' in m) m.metalness = matKey === 'concrete' || matKey === 'soil' ? 0.08 : 0.42;
            if ('roughness' in m) m.roughness = matKey === 'concrete' || matKey === 'soil' ? 0.85 : 0.34;
          }
        }
        m.needsUpdate = true;
      });
    }

    function dispose() {
      root.traverse((obj) => {
        if (obj.isMesh && obj.geometry) obj.geometry.dispose();
      });
      Object.values(mats).forEach((m) => m.dispose());
    }

    setDoorOpen(0);
    setVentOpen(0);

    return {
      root,
      componentMeshes,
      setDoorOpen,
      setVentOpen,
      setFilmVisible,
      setColorCodeMode,
      dispose,
    };
  }

  /**
   * Builds Model 1: Parametric Rectangular Prism Greenhouse for any (width, length, height).
   */
  function buildRectangular({ width = 10.0, length = 10.0, height = 2.0 }) {
    const W = Math.max(3.0, width);
    const L = Math.max(3.0, length);
    const h = Math.max(1.4, height);
    const halfW = W / 2;
    const halfL = L / 2;

    const sideBays = Math.max(2, Math.round(L / 2.5));
    const endBays = Math.max(2, Math.round(W / 2.5));

    const { mats, snapshot } = makeMaterials();
    const root = new THREE.Group();
    root.name = 'parametricRectangularGreenhouse';

    const componentMeshes = new Map();
    Object.keys(COMPONENTS_DATA).forEach((id) => componentMeshes.set(id, []));

    const register = (mesh, partName) => {
      mesh.userData.partName = partName;
      componentMeshes.get(partName)?.push(mesh);
      return mesh;
    };

    // 1. CHS_Hoops (Vertical corner & perimeter wall posts)
    const postPositions = [];
    for (let i = 0; i <= sideBays; i++) {
      const z = -halfL + (i / sideBays) * L;
      postPositions.push([-halfW, z], [halfW, z]);
    }
    for (let i = 1; i < endBays; i++) {
      const x = -halfW + (i / endBays) * W;
      postPositions.push([x, -halfL], [x, halfL]);
    }
    const postGeo = new THREE.CylinderGeometry(0.022, 0.022, h, 8);
    postPositions.forEach(([px, pz]) => {
      const post = new THREE.Mesh(postGeo, mats.steel);
      post.position.set(px, h / 2, pz);
      post.castShadow = true;
      post.receiveShadow = true;
      root.add(register(post, 'CHS_Hoops'));
    });

    // Door jamb posts on front wall (-halfL)
    const doorW = Math.min(0.9, W * 0.4);
    const halfDoor = doorW / 2;
    const doorH = Math.min(1.94, h - 0.04);
    [-halfDoor, halfDoor].forEach((dx) => {
      root.add(
        register(
          createPipeBetween(
            new THREE.Vector3(dx, 0, -halfL),
            new THREE.Vector3(dx, h, -halfL),
            0.018,
            mats.steel
          ),
          'CHS_Hoops'
        )
      );
    });
    root.add(
      register(
        createPipeBetween(
          new THREE.Vector3(-halfDoor, doorH, -halfL),
          new THREE.Vector3(halfDoor, doorH, -halfL),
          0.018,
          mats.steel
        ),
        'CHS_Hoops'
      )
    );

    // 2. Purlins (Top perimeter beams, ridge beam & intermediate roof rafters)
    const beams = [
      [new THREE.Vector3(-halfW, h, -halfL), new THREE.Vector3(halfW, h, -halfL)],
      [new THREE.Vector3(-halfW, h, halfL), new THREE.Vector3(halfW, h, halfL)],
      [new THREE.Vector3(-halfW, h, -halfL), new THREE.Vector3(-halfW, h, halfL)],
      [new THREE.Vector3(halfW, h, -halfL), new THREE.Vector3(halfW, h, halfL)],
      [new THREE.Vector3(0, h, -halfL), new THREE.Vector3(0, h, halfL)],
    ];
    for (let i = 1; i < sideBays; i++) {
      const z = -halfL + (i / sideBays) * L;
      beams.push([new THREE.Vector3(-halfW, h, z), new THREE.Vector3(halfW, h, z)]);
    }
    beams.forEach(([a, b]) => {
      root.add(register(createPipeBetween(a, b, 0.018, mats.steel), 'Purlins'));
    });

    // 3. Poly_Film (Flat roof + upper walls above vent band + front wall with door cutout)
    const filmGroup = new THREE.Group();
    const ventBotY = 0.25;
    const ventTopY = Math.min(h - 0.35, 1.25);

    const roofMesh = new THREE.Mesh(new THREE.PlaneGeometry(W, L), mats.film);
    roofMesh.rotation.x = -Math.PI / 2;
    roofMesh.position.y = h + 0.012;
    roofMesh.renderOrder = 3;
    filmGroup.add(register(roofMesh, 'Poly_Film'));

    const upperWallH = Math.max(0.1, h - ventTopY);
    [-1, 1].forEach((side) => {
      const uWall = new THREE.Mesh(new THREE.PlaneGeometry(L, upperWallH), mats.film);
      uWall.rotation.y = side * (Math.PI / 2);
      uWall.position.set(side * (halfW + 0.012), ventTopY + upperWallH / 2, 0);
      uWall.renderOrder = 3;
      filmGroup.add(register(uWall, 'Poly_Film'));

      const lSkirt = new THREE.Mesh(new THREE.PlaneGeometry(L, ventBotY), mats.film);
      lSkirt.rotation.y = side * (Math.PI / 2);
      lSkirt.position.set(side * (halfW + 0.012), ventBotY / 2, 0);
      lSkirt.renderOrder = 3;
      filmGroup.add(register(lSkirt, 'Poly_Film'));
    });

    const rearMesh = new THREE.Mesh(new THREE.PlaneGeometry(W, h), mats.film);
    rearMesh.position.set(0, h / 2, halfL + 0.012);
    rearMesh.renderOrder = 3;
    filmGroup.add(register(rearMesh, 'Poly_Film'));

    const fShape = new THREE.Shape();
    fShape.moveTo(-halfW, 0);
    fShape.lineTo(-halfDoor, 0);
    fShape.lineTo(-halfDoor, doorH);
    fShape.lineTo(halfDoor, doorH);
    fShape.lineTo(halfDoor, 0);
    fShape.lineTo(halfW, 0);
    fShape.lineTo(halfW, h);
    fShape.lineTo(-halfW, h);
    fShape.closePath();
    const frontMesh = new THREE.Mesh(new THREE.ShapeGeometry(fShape), mats.film);
    frontMesh.position.z = -halfL - 0.012;
    frontMesh.renderOrder = 3;
    filmGroup.add(register(frontMesh, 'Poly_Film'));
    root.add(filmGroup);

    // 4. Locking_Channels
    const lockGeoZ = new THREE.BoxGeometry(0.024, 0.024, L + 0.04);
    const lockGeoX = new THREE.BoxGeometry(W + 0.04, 0.024, 0.024);
    [-1, 1].forEach((side) => {
      [ventBotY, ventTopY, h].forEach((ly) => {
        const rail = new THREE.Mesh(lockGeoZ, mats.locking);
        rail.position.set(side * (halfW + 0.016), ly, 0);
        root.add(register(rail, 'Locking_Channels'));
      });
      [0.03, h].forEach((ly) => {
        const eRail = new THREE.Mesh(lockGeoX, mats.locking);
        eRail.position.set(0, ly, side * (halfL + 0.016));
        root.add(register(eRail, 'Locking_Channels'));
      });
    });

    // 5. Side_Vent_Mesh (perimeter wall ventilation insect net along both sides)
    const ventGroup = new THREE.Group();
    const ventH = Math.max(0.2, ventTopY - ventBotY);
    ventGroup.position.y = ventTopY;
    [-1, 1].forEach((side) => {
      const meshGeo = new THREE.PlaneGeometry(L, ventH);
      meshGeo.translate(0, -ventH / 2, 0);
      const vMesh = new THREE.Mesh(meshGeo, mats.mesh);
      vMesh.rotation.y = side * (Math.PI / 2);
      vMesh.position.x = side * (halfW + 0.014);
      vMesh.renderOrder = 2;
      ventGroup.add(register(vMesh, 'Side_Vent_Mesh'));
    });
    root.add(ventGroup);

    // 6. Entry_Door (left hinge pivot at (-halfDoor, 0, -halfL))
    const doorPivot = new THREE.Group();
    doorPivot.position.set(-halfDoor, 0, -halfL - 0.01);
    const shs = 0.036;
    const leafH = doorH - 0.015;
    const stileGeo = new THREE.BoxGeometry(shs, leafH, shs);
    const railDGeo = new THREE.BoxGeometry(doorW - shs * 2, shs, shs);
    const hStile = new THREE.Mesh(stileGeo, mats.door);
    hStile.position.set(shs / 2, leafH / 2 + 0.01, 0);
    const lStile = new THREE.Mesh(stileGeo, mats.door);
    lStile.position.set(doorW - shs / 2, leafH / 2 + 0.01, 0);
    const bRail = new THREE.Mesh(railDGeo, mats.door);
    bRail.position.set(doorW / 2, shs / 2 + 0.01, 0);
    const tRail = new THREE.Mesh(railDGeo, mats.door);
    tRail.position.set(doorW / 2, leafH - shs / 2 + 0.01, 0);
    const mRail = new THREE.Mesh(railDGeo, mats.door);
    mRail.position.set(doorW / 2, leafH * 0.5, 0);
    const infill = new THREE.Mesh(new THREE.PlaneGeometry(doorW - shs * 2, leafH - shs * 2), mats.film);
    infill.position.set(doorW / 2, leafH / 2 + 0.01, 0);
    infill.renderOrder = 3;
    [hStile, lStile, bRail, tRail, mRail, infill].forEach((m) => {
      m.castShadow = m !== infill;
      doorPivot.add(register(m, 'Entry_Door'));
    });
    root.add(doorPivot);

    // 7. Concrete_Footings under every perimeter post
    const pierGeo = new THREE.BoxGeometry(0.22, 0.28, 0.22);
    const piers = new THREE.InstancedMesh(pierGeo, mats.concrete, postPositions.length);
    piers.castShadow = true;
    piers.receiveShadow = true;
    const dummy = new THREE.Object3D();
    postPositions.forEach(([px, pz], idx) => {
      dummy.position.set(px, -0.08, pz);
      dummy.updateMatrix();
      piers.setMatrixAt(idx, dummy.matrix);
    });
    piers.instanceMatrix.needsUpdate = true;
    root.add(register(piers, 'Concrete_Footings'));

    // 8. Soil_Bed
    const soilGeo = new THREE.PlaneGeometry(W - 0.08, L - 0.08, 40, 40);
    soilGeo.rotateX(-Math.PI / 2);
    const sPos = soilGeo.attributes.position;
    for (let i = 0; i < sPos.count; i++) {
      const sx = sPos.getX(i);
      const sz = sPos.getZ(i);
      const furrow = Math.cos((sx / halfW) * Math.PI * 5.5);
      sPos.setY(i, 0.012 + 0.02 * Math.max(-0.4, furrow) + 0.006 * Math.sin(sx * 9 + sz * 4));
    }
    soilGeo.computeVertexNormals();
    const soilMesh = new THREE.Mesh(soilGeo, mats.soil);
    soilMesh.receiveShadow = true;
    root.add(register(soilMesh, 'Soil_Bed'));

    function setDoorOpen(ratio) {
      doorPivot.rotation.y = THREE.MathUtils.degToRad(105) * THREE.MathUtils.clamp(ratio, 0, 1);
    }

    function setVentOpen(ratio) {
      const t = THREE.MathUtils.clamp(ratio, 0, 1);
      ventGroup.scale.y = THREE.MathUtils.lerp(1.0, 0.04, t);
    }

    function setFilmVisible(v) {
      filmGroup.visible = Boolean(v);
    }

    function setColorCodeMode(enabled) {
      root.traverse((obj) => {
        if (!obj.isMesh) return;
        const part = obj.userData.partName;
        const spec = COMPONENTS_DATA[part];
        if (!spec) return;
        const matKey =
          part === 'Poly_Film'
            ? 'film'
            : part === 'Side_Vent_Mesh'
              ? 'mesh'
              : part === 'Locking_Channels'
                ? 'locking'
                : part === 'Entry_Door' && obj.geometry.type === 'PlaneGeometry'
                  ? 'film'
                  : part === 'Entry_Door'
                    ? 'door'
                    : part === 'Concrete_Footings'
                      ? 'concrete'
                      : part === 'Soil_Bed'
                        ? 'soil'
                        : 'steel';
        const base = snapshot.get(matKey);
        const m = obj.material;
        if (!base || !m) return;
        if (!enabled) {
          m.color.copy(base.color);
          m.map = base.map;
          if ('metalness' in m) m.metalness = base.metalness;
          if ('roughness' in m) m.roughness = base.roughness;
          if ('transmission' in m) m.transmission = base.transmission;
          m.opacity = base.opacity;
        } else {
          m.color.set(spec.diagramHex);
          if (matKey === 'film') {
            m.transmission = 0.14;
            m.opacity = 0.36;
          } else if (matKey !== 'mesh') {
            m.map = null;
            if ('metalness' in m) m.metalness = matKey === 'concrete' || matKey === 'soil' ? 0.08 : 0.42;
            if ('roughness' in m) m.roughness = matKey === 'concrete' || matKey === 'soil' ? 0.85 : 0.34;
          }
        }
        m.needsUpdate = true;
      });
    }

    function dispose() {
      root.traverse((obj) => {
        if (obj.isMesh && obj.geometry) obj.geometry.dispose();
      });
      Object.values(mats).forEach((m) => m.dispose());
    }

    setDoorOpen(0);
    setVentOpen(0);

    return {
      root,
      componentMeshes,
      setDoorOpen,
      setVentOpen,
      setFilmVisible,
      setColorCodeMode,
      dispose,
    };
  }

  return {
    buildSemicircular,
    buildRectangular,
  };
}
