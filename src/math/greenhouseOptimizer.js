/**
 * Single-variable calculus optimization & ETB Bill-of-Quantities engine
 * implementing: "Optimizing the Design of Agricultural Greenhouses in Shaggar City"
 * (Shaggar Institute of Technology, MA1010 Calculus I).
 */

export const UNIT_COSTS_ETB = {
  filmPerSqM: 96, // 200 µm UV-stabilized LDPE
  steelPerM: 804, // Galvanized CHS pipe (~3.48 kg/m)
  lockingChannelPerM: 177, // Galvanized channel + wiggle wire
  insectMeshPerSqM: 96, // 40-50 mesh anti-insect net
  ventCrankPerSet: 4500, // 25m roll-up tube + manual gear crank
  doorPerSet: 15000, // Hinged metal door assembly
  footingPerPiece: 850, // Cast concrete pier block
  laborSemiBase: 35000, // Semicircular arch labor & fasteners
  laborRectBase: 28000, // Rectangular prism labor & fasteners
};

export const FEASIBLE_HEIGHT_MIN = 2.0;
export const FEASIBLE_HEIGHT_MAX = 2.5;

/**
 * Computes geometry, calculus derivatives, and itemized ETB cost for Model 2:
 * Full Semicircular Arch (no vertical side walls).
 *
 * When lockArea is true:  W = 2r, L = A / (2r), h_max = r.
 * When lockArea is false: r and L vary freely, A = 2rL.
 */
export function computeSemicircularMetrics({
  area = 100,
  radius = 2.0,
  length = 25.0,
  lockArea = true,
}) {
  const r = Math.max(1.2, radius);
  const W = 2 * r;
  const L = lockArea ? area / W : Math.max(4.0, length);
  const A = lockArea ? area : W * L;
  const hMax = r;

  // Covering surface area: S_semi = pi*r*L + pi*r^2 = (pi*A)/2 + pi*r^2
  const roofArea = Math.PI * r * L;
  const endWallsArea = Math.PI * r * r;
  const S = roofArea + endWallsArea;

  // Enclosed air volume: V_semi = (1/2)*pi*r^2*L = (pi*A*r)/4
  const V = 0.5 * Math.PI * r * r * L;
  const svRatio = S / V;

  // Single-variable derivatives w.r.t. r (holding A fixed):
  // S_semi(r) = (pi * A) / 2 + pi * r^2
  // dS/dr = 2 * pi * r, d^2S/dr^2 = 2 * pi > 0
  const dSdr = 2 * Math.PI * r;
  const d2Sdr2 = 2 * Math.PI;

  // Structural quantities (matching Table 2 at r=2.0, L=25.0 -> 21 hoops @ 1.25m)
  const hoopCount = Math.max(2, Math.round(L / 1.25) + 1);
  const hoopArcLength = Math.PI * r;
  const hoopsTotalM = hoopCount * hoopArcLength;
  const purlinsTotalM = 5 * L;
  const steelTotalM = hoopsTotalM + purlinsTotalM;

  // Locking channels: 2 base sills (2L) + 2 vent rails (2L) + 2 arch end rims (2*pi*r)
  const lockingTotalM = 4 * L + 2 * Math.PI * r;

  // Side vent insect mesh: 2 sides * L * 0.80 m height
  const meshArea = 2 * L * 0.8;
  const ventSets = 2;
  const doorSets = 1;
  const footingsCount = 2 * hoopCount;

  // Scale labor mildly if area deviates significantly from 100 m²
  const laborCost = Math.round(UNIT_COSTS_ETB.laborSemiBase * (0.4 + 0.6 * (A / 100)));

  const boq = [
    {
      item: 'UV-Stabilized Poly Film',
      qty: S,
      unit: 'm²',
      unitPrice: UNIT_COSTS_ETB.filmPerSqM,
      total: Math.round(S * UNIT_COSTS_ETB.filmPerSqM),
    },
    {
      item: 'Galvanized CHS Arch Hoops',
      qty: hoopsTotalM,
      unit: 'm',
      unitPrice: UNIT_COSTS_ETB.steelPerM,
      total: Math.round(hoopsTotalM * UNIT_COSTS_ETB.steelPerM),
    },
    {
      item: 'Longitudinal Steel Purlins',
      qty: purlinsTotalM,
      unit: 'm',
      unitPrice: UNIT_COSTS_ETB.steelPerM,
      total: Math.round(purlinsTotalM * UNIT_COSTS_ETB.steelPerM),
    },
    {
      item: 'Film Locking Channels & Wire',
      qty: lockingTotalM,
      unit: 'm',
      unitPrice: UNIT_COSTS_ETB.lockingChannelPerM,
      total: Math.round(lockingTotalM * UNIT_COSTS_ETB.lockingChannelPerM),
    },
    {
      item: 'Side Vent Insect Mesh',
      qty: meshArea,
      unit: 'm²',
      unitPrice: UNIT_COSTS_ETB.insectMeshPerSqM,
      total: Math.round(meshArea * UNIT_COSTS_ETB.insectMeshPerSqM),
    },
    {
      item: 'Roll-Up Vent Tubes & Cranks',
      qty: ventSets,
      unit: 'set',
      unitPrice: UNIT_COSTS_ETB.ventCrankPerSet,
      total: ventSets * UNIT_COSTS_ETB.ventCrankPerSet,
    },
    {
      item: 'End-Wall Entry Door',
      qty: doorSets,
      unit: 'set',
      unitPrice: UNIT_COSTS_ETB.doorPerSet,
      total: doorSets * UNIT_COSTS_ETB.doorPerSet,
    },
    {
      item: 'Concrete Footings',
      qty: footingsCount,
      unit: 'pcs',
      unitPrice: UNIT_COSTS_ETB.footingPerPiece,
      total: footingsCount * UNIT_COSTS_ETB.footingPerPiece,
    },
    {
      item: 'Labor & Fasteners',
      qty: 1,
      unit: 'lump',
      unitPrice: laborCost,
      total: laborCost,
    },
  ];

  const totalCostETB = boq.reduce((acc, row) => acc + row.total, 0);
  const inFeasibleHeight = hMax >= FEASIBLE_HEIGHT_MIN - 1e-4 && hMax <= FEASIBLE_HEIGHT_MAX + 1e-4;
  const isAtOptimum = lockArea && Math.abs(r - FEASIBLE_HEIGHT_MIN) < 0.015;

  return {
    model: 'semicircular',
    area: A,
    width: W,
    length: L,
    radius: r,
    height: hMax,
    coverArea: S,
    volume: V,
    svRatio,
    aspectRatio: L / W,
    hoopCount,
    footingsCount,
    steelTotalM,
    lockingTotalM,
    meshArea,
    derivativeLabel: 'dS/dr',
    derivativeVal: dSdr,
    secondDerivativeLabel: 'd²S/dr²',
    secondDerivativeVal: d2Sdr2,
    optimumNote: `Global min on [2.00, 2.50] m is at boundary r* = 2.00 m (dS/dr = 2πr > 0)`,
    inFeasibleHeight,
    isAtOptimum,
    boq,
    totalCostETB,
  };
}

/**
 * Computes geometry, calculus derivatives, and itemized ETB cost for Model 1:
 * Rectangular Prism Greenhouse.
 *
 * When lockArea is true:  L = A / W.
 * When lockArea is false: W and L vary freely, A = W * L.
 */
export function computeRectangularMetrics({
  area = 100,
  width = 10.0,
  length = 10.0,
  height = 2.0,
  lockArea = true,
}) {
  const W = Math.max(3.0, width);
  const L = lockArea ? area / W : Math.max(3.0, length);
  const A = lockArea ? area : W * L;
  const h = Math.max(1.4, height);

  // Covering surface area: S_rect = L*W + 2*h*L + 2*h*W
  const S = A + 2 * h * (L + W);
  const V = A * h;
  const svRatio = S / V;

  // Calculus derivatives w.r.t. W holding A and h fixed:
  // S_rect(W) = A + 2h(A/W + W)
  // dS/dW = 2h(1 - A/W^2), d^2S/dW^2 = 4Ah / W^3 > 0
  const dSdW = 2 * h * (1 - A / (W * W));
  const d2SdW2 = (4 * A * h) / (W * W * W);

  // Structural quantities matching Table 3 at W=10, L=10, h=2.0 -> 16 posts (32m), 80m beams/rafters
  const sideBays = Math.max(2, Math.round(L / 2.5));
  const endBays = Math.max(2, Math.round(W / 2.5));
  // Perimeter posts spaced ~2.5 m -> 2*(sideBays + endBays) = 16 posts at 10x10m
  const postCount = 2 * (sideBays + endBays);
  const postsTotalM = postCount * h;

  // Top perimeter beams (2W + 2L) + intermediate roof rafters across W ((sideBays - 1)*W + 1 ridge L)
  // At W=10, L=10, sideBays=4 -> 40 + 30 + 10 = 80.00 m exact match to Table 3!
  const beamsRaftersM = 2 * (W + L) + (sideBays - 1) * W + L;
  const steelTotalM = postsTotalM + beamsRaftersM;

  // Film locking channels: top + bottom perimeter = 4*(W + L) = 80.00 m
  const lockingTotalM = 4 * (W + L);

  // Perimeter ventilation insect mesh band (1.0 m strip around 2*(W + L) = 40.00 m² at 10x10m)
  const meshArea = Math.min(2 * (W + L) * 1.0, 2 * (W + L) * (h * 0.5));
  const doorSets = 1;
  const footingsCount = postCount;
  const laborCost = Math.round(UNIT_COSTS_ETB.laborRectBase * (0.4 + 0.6 * (A / 100)));

  const boq = [
    {
      item: 'UV-Stabilized Poly Film',
      qty: S,
      unit: 'm²',
      unitPrice: UNIT_COSTS_ETB.filmPerSqM,
      total: Math.round(S * UNIT_COSTS_ETB.filmPerSqM),
    },
    {
      item: 'Vertical Corner & Wall Posts',
      qty: postsTotalM,
      unit: 'm',
      unitPrice: UNIT_COSTS_ETB.steelPerM,
      total: Math.round(postsTotalM * UNIT_COSTS_ETB.steelPerM),
    },
    {
      item: 'Top Perimeter Beams & Rafters',
      qty: beamsRaftersM,
      unit: 'm',
      unitPrice: UNIT_COSTS_ETB.steelPerM,
      total: Math.round(beamsRaftersM * UNIT_COSTS_ETB.steelPerM),
    },
    {
      item: 'Film Locking Channels & Wire',
      qty: lockingTotalM,
      unit: 'm',
      unitPrice: UNIT_COSTS_ETB.lockingChannelPerM,
      total: Math.round(lockingTotalM * UNIT_COSTS_ETB.lockingChannelPerM),
    },
    {
      item: 'Wall Ventilation Insect Mesh',
      qty: meshArea,
      unit: 'm²',
      unitPrice: UNIT_COSTS_ETB.insectMeshPerSqM,
      total: Math.round(meshArea * UNIT_COSTS_ETB.insectMeshPerSqM),
    },
    {
      item: 'Entry Door',
      qty: doorSets,
      unit: 'set',
      unitPrice: UNIT_COSTS_ETB.doorPerSet,
      total: doorSets * UNIT_COSTS_ETB.doorPerSet,
    },
    {
      item: 'Concrete Footings',
      qty: footingsCount,
      unit: 'pcs',
      unitPrice: UNIT_COSTS_ETB.footingPerPiece,
      total: footingsCount * UNIT_COSTS_ETB.footingPerPiece,
    },
    {
      item: 'Labor & Fasteners',
      qty: 1,
      unit: 'lump',
      unitPrice: laborCost,
      total: laborCost,
    },
  ];

  const totalCostETB = boq.reduce((acc, row) => acc + row.total, 0);
  const inFeasibleHeight = h >= FEASIBLE_HEIGHT_MIN - 1e-4 && h <= FEASIBLE_HEIGHT_MAX + 1e-4;
  const optW = Math.sqrt(A);
  const isAtOptimum =
    lockArea && Math.abs(W - optW) < 0.15 && Math.abs(h - FEASIBLE_HEIGHT_MIN) < 0.02;

  return {
    model: 'rectangular',
    area: A,
    width: W,
    length: L,
    height: h,
    sideBays,
    endBays,
    postCount,
    coverArea: S,
    volume: V,
    svRatio,
    aspectRatio: Math.max(L / W, W / L),
    footingsCount,
    steelTotalM,
    lockingTotalM,
    meshArea,
    derivativeLabel: 'dS/dW',
    derivativeVal: dSdW,
    secondDerivativeLabel: 'd²S/dW²',
    secondDerivativeVal: d2SdW2,
    optimumW: optW,
    optimumNote: `Local min at W* = √A = ${optW.toFixed(2)} m; global min at lower cap h* = 2.00 m`,
    inFeasibleHeight,
    isAtOptimum,
    boq,
    totalCostETB,
  };
}
