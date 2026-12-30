/* Vande Bharat motor coach — 3D anatomy viewer.
   Geometry notes: x = along the coach, y = up (rail head = 0), z = across. Dimensions come from the ICF GA drawings
   in the two reference presentations (Sources tab): body 23,100 mm, 24,000 mm over gangway shrouds, width 3,240 mm, bogie centres 14,900 mm,
   wheelbase 2,700 mm (assumed from the bogie slide proportions), floor 1,320 mm, broad gauge 1,676 mm. */
(function () {
'use strict';
const $ = id => document.getElementById(id);
const V3 = THREE.Vector3;
/* NIDAAN: canvas fonts, matching coach.css (--disp, --mono) */
const DISP = "'Exo 2', Inter, sans-serif", MONO = "'JetBrains Mono', monospace";
const C = h => new THREE.Color(h).convertSRGBToLinear();
const TAU = Math.PI * 2;

/* ───────────────────────── state ───────────────────────── */
const state = {
  explode: 0.8, target: 0.8, mode: 'classic', variant: 'cc', labels: true, sim: false, edges: false, dark: false, type: 'DTC', pos: 1, zone: 'NR', base: 193472, trainNo: '22436', dest: 'NEW DELHI', panto: true, cut: false, preset: 'iso',
  vis: { 1: true, 2: true, 3: true, 4: true, 5: true, 6: true }, iso: null, sel: 'nose', hov: null, t: 0, ga: false,
  guides: true, run: false, speed: 90, runX: 0, exBefore: .8, night: false, lights: true, lead: true, darkBefore: false
};
const mkCam = (yaw, pitch, dist, tx, ty, tz) => ({ yaw, pitch, dist, tgt: new V3(tx, ty, tz), tYaw: yaw, tPitch: pitch, tDist: dist, tTgt: new V3(tx, ty, tz) });
const cam = mkCam(-0.62, 0.28, 50, -2.2, 2.2, 0);

/* ───────────────────────── materials ───────────────────────── */
const matCache = {};
function std(color, metal = 0.3, rough = 0.5, extra = {}) {
  const k = color + '|' + metal + '|' + rough + '|' + JSON.stringify(extra);
  if (!matCache[k]) matCache[k] = new THREE.MeshStandardMaterial(Object.assign({ color: C(color), metalness: metal, roughness: rough }, extra));
  return matCache[k];
}
const M = {
  white: new THREE.MeshPhysicalMaterial({ color: C(0xF3F5F7), metalness: 0.12, roughness: 0.34, clearcoat: 0.7, clearcoatRoughness: 0.25 }),
  roof: new THREE.MeshPhysicalMaterial({ color: C(0xC4CBD3), metalness: 0.3, roughness: 0.4, clearcoat: 0.4 }),
  blue: new THREE.MeshPhysicalMaterial({ color: C(0x0B3A8F), metalness: 0.2, roughness: 0.3, clearcoat: 0.8 }),
  glass: new THREE.MeshPhysicalMaterial({ color: C(0x0A1322), metalness: 0.1, roughness: 0.04, clearcoat: 1, transparent: true, opacity: 0.62, envMapIntensity: 1.4 }),
  glassClear: new THREE.MeshPhysicalMaterial({ color: C(0xBFD8E8), metalness: 0, roughness: 0.05, transparent: true, opacity: 0.28, envMapIntensity: 1.2 }),
  steel: std(0xB9C0C8, 0.85, 0.35),
  dark: std(0x2A3039, 0.6, 0.5),
  rubber: std(0x1B1D21, 0.0, 0.9),
  led: new THREE.MeshBasicMaterial({ color: C(0xFFF6DC) }),
  door: new THREE.MeshPhysicalMaterial({ color: C(0x1C5C9E), metalness: 0.2, roughness: 0.3, clearcoat: 0.8 }),
  pin: new THREE.MeshPhysicalMaterial({ color: C(0x0B3A8F), metalness: 0.2, roughness: 0.3, clearcoat: 0.8 }),
  screen: new THREE.MeshPhysicalMaterial({ color: C(0x04070C), metalness: 0.2, roughness: 0.05, clearcoat: 1, transparent: true, opacity: 0.9, envMapIntensity: 1.6, side: THREE.DoubleSide })
};
const NM = { white: M.white.clone(), blue: M.blue.clone(), dark: new THREE.MeshStandardMaterial({ color: C(0x0B0E13), metalness: 0.4, roughness: 0.4, side: THREE.DoubleSide }) };
NM.white.side = NM.blue.side = THREE.DoubleSide;
const PAINT_MODES = {                       // body, accent band, door leaf, thin lines, roof, metalness, roughness
  classic: { white: 0xF3F5F7, blue: 0x1B2E8C, door: 0x1C5C9E, pin: 0x0B3A8F, roof: 0xC4CBD3, met: 0.12, rough: 0.34 },
  saffron: { white: 0xF26A1B, blue: 0x434950, door: 0xD85A10, pin: 0xFFF1DE, roof: 0xA9B0B8, met: 0.32, rough: 0.24 }
};

function tex(w, h, draw, repeat) {
  const c = document.createElement('canvas'); c.width = w; c.height = h; draw(c.getContext('2d'), w, h);
  const t = new THREE.CanvasTexture(c); t.encoding = THREE.sRGBEncoding; t.anisotropy = 4;
  if (repeat) { t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(repeat[0], repeat[1]); }
  return t;
}

/* ───────────────────────── geometry helpers ───────────────────────── */
function rrectShape(w, h, r) {
  const s = new THREE.Shape(), x = -w / 2, y = -h / 2;
  s.moveTo(x + r, y); s.lineTo(x + w - r, y); s.quadraticCurveTo(x + w, y, x + w, y + r);
  s.lineTo(x + w, y + h - r); s.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
  s.lineTo(x + r, y + h); s.quadraticCurveTo(x, y + h, x, y + h - r);
  s.lineTo(x, y + r); s.quadraticCurveTo(x, y, x + r, y);
  return s;
}
function rbox(sx, sy, sz, r, bev = 0.015) {            // rounded-corner box, sx along x, sy up, sz along z
  const g = new THREE.ExtrudeGeometry(rrectShape(sx, sz, Math.min(r, sx / 2.2, sz / 2.2)), { depth: Math.max(0.001, sy - 2 * bev), bevelEnabled: bev > 0, bevelSize: bev, bevelThickness: bev, bevelSegments: 2, curveSegments: 6 });
  g.rotateX(-Math.PI / 2); g.center(); return g;
}
function exX(shape, x0, d, opt) {                      // extrude a (z,y) shape along +x
  const g = new THREE.ExtrudeGeometry(shape, Object.assign({ depth: d, bevelEnabled: false, curveSegments: 10 }, opt));
  g.rotateY(-Math.PI / 2); g.translate(x0 + d, 0, 0); return g;
}
const HW = y => y <= 1.0 ? 1.5 : y < 1.25 ? 1.5 + (y - 1.0) * 0.48 : y <= 3.15 ? 1.62 : 1.62 - 0.22 * Math.pow((y - 3.15) / 0.45, 2);
function sidePts(y0, y1, t) {
  const ys = [y0, 1.0, 1.25, 3.15, 3.25, 3.35, 3.45, 3.55, 3.6, y1].filter(y => y >= y0 - 1e-6 && y <= y1 + 1e-6);
  const u = [...new Set(ys.map(v => +v.toFixed(4)))].sort((a, b) => a - b);
  const pts = [];
  u.forEach(y => pts.push(new THREE.Vector2(HW(y) - t, y)));
  for (let i = u.length - 1; i >= 0; i--) pts.push(new THREE.Vector2(-(HW(u[i]) - t), u[i]));
  return pts;
}
function tubeShape(y0, y1, t = 0.05) {
  const s = new THREE.Shape(sidePts(y0, y1, 0));
  s.holes.push(new THREE.Path(sidePts(y0 + t, y1 - t, t)));
  return s;
}
function roofShape(rise = .46) {   // NIDAAN: the rise is honoured, so a low roof is really lower
  const top = (hw, base, h) => { const p = []; for (let i = 0; i <= 28; i++) { const z = -hw + (2 * hw * i) / 28; p.push(new THREE.Vector2(z, base + h * Math.pow(Math.max(0, 1 - Math.pow(Math.abs(z) / hw, 2.4)), 0.8))); } return p; };
  const o = top(1.4, 3.6, rise);
  const sh = new THREE.Shape(); sh.moveTo(-1.4, 3.6); sh.lineTo(1.4, 3.6); for (let i = o.length - 1; i >= 0; i--) sh.lineTo(o[i].x, o[i].y);
  const hole = new THREE.Path(); const ip = top(1.34, 3.65, Math.max(.02, rise - .08)); hole.moveTo(-1.34, 3.65); hole.lineTo(1.34, 3.65); for (let i = ip.length - 1; i >= 0; i--) hole.lineTo(ip[i].x, ip[i].y);
  sh.holes.push(hole); return sh;
}
// NIDAAN: closes the end of the high roof where it steps down to the AC units and the pantograph
function roofCap(rise = .46) { const hw = 1.4, sh = new THREE.Shape(); sh.moveTo(-hw, 3.6); sh.lineTo(hw, 3.6); for (let i = 28; i >= 0; i--) { const z = -hw + (2 * hw * i) / 28; sh.lineTo(z, 3.6 + rise * Math.pow(Math.max(0, 1 - Math.pow(Math.abs(z) / hw, 2.4)), 0.8)); } return sh; }

/* NIDAAN: places above the floor, metres from the coach centre, measured from ICF's layouts in the V2 manual, Vol II
   (pp. 28 DTC, 29 MC, 30 TC, 32 NDTC). high: the high roof; ac: AC units, inner then outer end; door: plug doors;
   bays: full windows at -6.86 + 1.96 i; small: 0.6 m windows; wall: saloon partitions. The model's nose is shorter than the
   real one, so what lies between a DTC's cab and its front door is closed up a little. */
const PLACE = {
  MC: { high: [-8.57, 8.57], ac: [[-8.62, -11.2], [8.62, 11.2]], door: [-10.725, 10.725], bays: 8, small: [-9.0, 8.9], wall: [-7.68, 8.22] },
  TC: { high: [-4.46, 8.57], ac: [[-4.5, -7.07], [8.62, 11.2]], door: [-10.725, 10.725], bays: 8, small: [-9.0, 8.9], wall: [-7.68, 8.22] },
  DTC: { high: [-8.6, 4.52], ac: [[4.56, 7.14], [-8.64, -11.2]], door: [-10.745, 4.03], bays: 5, small: [-8.97, 2.51, 5.93], wall: [-7.78, 3.35] }
};
PLACE.NDTC = PLACE.MC;
const POCKET = -7.15, LOW = .2;      // the pantograph pocket of a TC runs from its electrical-panel end to here

/* ───────────────────────── scene registry ───────────────────────── */
let renderer, scene, camera, key, trackGroup;
const parts = [];            // {g, vec, layer, id, center}
const picks = [];            // meshes that carry userData.comp
const spinners = [];         // {obj, k}
const fans = [];
const lamps = [], lights = [], glows = [], scenGlows = [], flashRefs = [], markerRefs = { mats: [], glows: [] }, scen = [];
let hemiL, fillL, groundMesh, sleepers, gravelTex; let trackFit = [];
const seatSets = { cc: [], ec: [] };

function addMesh(g, geo, mat, x = 0, y = 0, z = 0, rot, o = {}) {
  const m = o.instances ? new THREE.InstancedMesh(geo, mat, o.instances) : new THREE.Mesh(geo, mat);
  m.position.set(x, y, z); if (rot) m.rotation.set(rot[0], rot[1], rot[2]);
  m.castShadow = o.noShadow ? false : true; m.receiveShadow = true;
  m.userData.comp = g.userData.id; m.userData.m0 = mat;
  g.add(m); if (!o.noPick) picks.push(m);
  return m;
}
// NIDAAN: join a finished part's many small meshes into one per material, so its detail costs few draw calls
function bake(g) {
  g.updateMatrixWorld(true);
  const inv = new THREE.Matrix4().copy(g.matrixWorld).invert(), sets = new Map(), gone = new Set();
  g.traverse(o => { if (!o.isMesh || o.isInstancedMesh || o.userData.fan || o.userData.blade) return; const k = [o.material.uuid, o.castShadow, o.userData.face || 0].join(); (sets.get(k) || sets.set(k, []).get(k)).push(o); });
  sets.forEach(list => {
    if (list.length < 2) return;
    const geos = list.map(o => { const q = o.geometry.index ? o.geometry.toNonIndexed() : o.geometry.clone(); q.applyMatrix4(new THREE.Matrix4().multiplyMatrices(inv, o.matrixWorld)); return q; });
    const all = new THREE.BufferGeometry();
    [['position', 3], ['normal', 3], ['uv', 2]].forEach(([n, size]) => { const out = new Float32Array(geos.reduce((t, q) => t + q.attributes.position.count * size, 0)); let at = 0; geos.forEach(q => { out.set(q.attributes[n].array, at); at += q.attributes.position.count * size; }); all.setAttribute(n, new THREE.BufferAttribute(out, size)); });
    const m = addMesh(g, all, list[0].material, 0, 0, 0, null, { noShadow: !list[0].castShadow }); if (list[0].userData.face) m.userData.face = list[0].userData.face;
    list.forEach(o => { gone.add(o); o.parent.remove(o); o.geometry.dispose(); }); geos.forEach(q => q.dispose());
  });
  for (let i = picks.length - 1; i >= 0; i--) if (gone.has(picks[i])) picks.splice(i, 1);
}
function newPart(id, vec, parent, registry) {
  const g = new THREE.Group(); g.userData.id = id;
  (parent || coachGroup).add(g);
  (registry || parts).push({ g, vec: new V3(vec[0], vec[1], vec[2]), layer: COMP_MAP[id].layer, id });
  return g;
}

/* ───────────────────────── environment ───────────────────────── */
function makeEnv(r) {
  const t = tex(512, 256, (c, w, h) => {
    const g = c.createLinearGradient(0, 0, 0, h);
    g.addColorStop(0, '#5E86C8'); g.addColorStop(.38, '#BFD3EC'); g.addColorStop(.5, '#F4F2EC'); g.addColorStop(.58, '#8B8F95'); g.addColorStop(1, '#3E4349');
    c.fillStyle = g; c.fillRect(0, 0, w, h);
    const s = c.createRadialGradient(w * .62, h * .2, 2, w * .62, h * .2, 60); s.addColorStop(0, 'rgba(255,255,255,1)'); s.addColorStop(1, 'rgba(255,255,255,0)'); c.fillStyle = s; c.fillRect(0, 0, w, h);
  });
  t.mapping = THREE.EquirectangularReflectionMapping;
  const pm = new THREE.PMREMGenerator(r); const rt = pm.fromEquirectangular(t); pm.dispose(); t.dispose();
  return rt.texture;
}
function addLights(sc, shadows) {
  sc.add(new THREE.HemisphereLight(0xffffff, 0x4a5568, 0.35));
  const k = new THREE.DirectionalLight(0xffffff, 1.5); k.position.set(14, 26, 18);
  if (shadows) {
    k.castShadow = true; k.shadow.mapSize.set(2048, 2048); k.shadow.bias = -0.0004; k.shadow.normalBias = 0.03;
    const c = k.shadow.camera; c.left = -20; c.right = 20; c.top = 16; c.bottom = -16; c.near = 5; c.far = 90;
  }
  sc.add(k);
  const f = new THREE.DirectionalLight(0x9db8e6, 0.45); f.position.set(-18, 8, -14); sc.add(f);
  return k;
}

/* ───────────────────────── lamps, glows and beams (they switch with the Lights toggle and the Night scene) ───────────────────────── */
const LAMP_ON = C(0xFFF6DC), LAMP_OFF = C(0x6E747B);
const glowTex = tex(128, 128, (c, w, h) => { const g = c.createRadialGradient(w / 2, h / 2, 0, w / 2, h / 2, w / 2); g.addColorStop(0, 'rgba(255,255,255,1)'); g.addColorStop(.25, 'rgba(255,255,255,.55)'); g.addColorStop(1, 'rgba(255,255,255,0)'); c.fillStyle = g; c.fillRect(0, 0, w, h); });
const beamTex = tex(32, 256, (c, w, h) => { const g = c.createLinearGradient(0, 0, 0, h); g.addColorStop(0, 'rgba(255,244,214,.9)'); g.addColorStop(.12, 'rgba(255,244,214,.42)'); g.addColorStop(1, 'rgba(255,244,214,0)'); c.fillStyle = g; c.fillRect(0, 0, w, h); });
function lampMat(on, off) { const m = new THREE.MeshBasicMaterial({ color: C(on) }); lamps.push({ m, on: C(on), off: C(off === undefined ? 0x3A3F46 : off) }); return m; }
function glowAt(g, x, y, z, size, color, d, n, head, reg) {
  const m = new THREE.SpriteMaterial({ map: glowTex, color: C(color), transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false, fog: false });
  const sp = new THREE.Sprite(m); sp.position.set(x, y, z); sp.scale.set(size, size, 1); g.add(sp);
  const o = { m, o: sp, d, n, head: !!head }; (reg || glows).push(o); return o;
}
function headBeam(g, p, sg) {                                   // three nested cones give a soft-edged beam
  const h = 42;
  [[1.3, .2], [2.3, .16], [3.5, .12]].forEach(([r, n]) => {
    const geo = new THREE.ConeGeometry(r, h, 24, 1, true); geo.translate(0, -h / 2, 0); geo.rotateZ(Math.PI / 2 - .045); geo.rotateY(-sg * .05);
    const m = new THREE.MeshBasicMaterial({ map: beamTex, transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide, fog: false });
    const mesh = new THREE.Mesh(geo, m); mesh.position.copy(p); mesh.renderOrder = 5; g.add(mesh); glows.push({ m, o: mesh, d: n * .12, n, head: true });
  });
}

/* ───────────────────────── bogie (shared by main scene and the lab) ───────────────────────── */
class Helix extends THREE.Curve {
  constructor(r, h, n) { super(); this.r = r; this.h = h; this.n = n; }
  getPoint(t, o = new V3()) { const a = t * TAU * this.n; return o.set(Math.cos(a) * this.r, (t - 0.5) * this.h, Math.sin(a) * this.r); }
}
function wheelGeo(sign) {
  let P = [[.092, -.0675], [.19, -.0675], [.19, -.0225], [.39, -.0225], [.39, -.0675], [.505, -.0675], [.505, -.0525], [.476, -.035], [.470, .0675], [.39, .0675], [.39, .0225], [.19, .0225], [.19, .0675], [.092, .0675], [.092, -.0675]];
  P = P.map(p => new THREE.Vector2(p[0], p[1] * sign)); if (sign < 0) P.reverse();
  const g = new THREE.LatheGeometry(P, 64); g.rotateX(Math.PI / 2); return g;
}
const discGeo = (() => { const g = new THREE.LatheGeometry([[.21, -.0175], [.375, -.0175], [.375, .0175], [.21, .0175], [.21, -.0175]].map(p => new THREE.Vector2(p[0], p[1])), 56); g.rotateX(Math.PI / 2); return g; })();
const airSpringGeo = new THREE.LatheGeometry([[.001, 0], [.25, 0], [.29, .04], [.30, .10], [.27, .17], [.22, .20], [.001, .20]].map(p => new THREE.Vector2(p[0], p[1])), 32);
const helixGeo = new THREE.TubeGeometry(new Helix(0.07, 0.22, 5.5), 90, 0.014, 6, false);
function frameSideGeo() {
  const s = new THREE.Shape();
  [[-1.75, .98], [-1.0, .98], [-.7, .80], [.7, .80], [1.0, .98], [1.75, .98], [1.75, .82], [1.05, .82], [.78, .62], [-.78, .62], [-1.05, .82], [-1.75, .82]].forEach((p, i) => i ? s.lineTo(p[0], p[1]) : s.moveTo(p[0], p[1]));
  const g = new THREE.ExtrudeGeometry(s, { depth: .17, bevelEnabled: true, bevelSize: .015, bevelThickness: .015, bevelSegments: 2 }); g.translate(0, 0, -.085); return g;
}

function buildBogie(root, o) {
  o = o || {}; const cad = !!o.cad;
  const comps = [], spin = [];
  const P = cad
    ? { frame: 0x22D3EE, link: 0x6366F1, motor: 0x60A5FA, gear: 0x3B82F6, wheel: 0x4ADE80, axle: 0xC026D3, disc: 0xF59E0B, cal: 0xD9F99D, abox: 0x06B6D4, air: 0xF87171, spring: 0xFACC15, damp: 0xFB7185 }
    : { frame: 0x2F3A46, link: 0x3B4553, motor: 0x2B6A68, gear: 0x8D96A0, wheel: 0x7A838E, axle: 0x9AA3AD, disc: 0x6B5B52, cal: 0x4C5560, abox: 0x20252B, air: 0xB23A3A, spring: 0xB8A24A, damp: 0x3A6EA5 };
  const mat = (c, m, r) => cad ? std(c, 0.1, 0.55) : std(c, m, r);
  const comp = (id, vec) => { const g = new THREE.Group(); g.userData.id = id; root.add(g); comps.push({ id, g, vec }); return g; };
  const put = (g, geo, m, x, y, z, rot, extra) => addMesh(g, geo, m, x, y, z, rot, Object.assign({ noPick: !!o.noPick }, extra));
  const ds = (c, m, r) => { const k = mat(c, m, r); return k; };
  const wheelMat = new THREE.MeshStandardMaterial({ color: C(P.wheel), metalness: cad ? 0.1 : 0.85, roughness: cad ? 0.5 : 0.38, side: THREE.DoubleSide });
  const discMat = new THREE.MeshStandardMaterial({ color: C(P.disc), metalness: 0.7, roughness: 0.5, side: THREE.DoubleSide });
  const AX = [-1.35, 1.35], Y = 0.476;

  // 5.1 frame: two side frames, two transoms, two air-spring outriggers
  let g = comp('bogie_frame', [0, 0.5, 0]);
  const sideGeo = frameSideGeo();
  [-1, 1].forEach(s => {
    put(g, sideGeo, mat(P.frame, .5, .55), 0, 0, s * .62);
    put(g, new THREE.BoxGeometry(.56, .14, .5), mat(P.frame, .5, .55), 0, .69, s * .86);
  });
  [-.3, .3].forEach(x => put(g, new THREE.BoxGeometry(.2, .18, 1.1), mat(P.frame, .5, .55), x, .71, 0));
  // 5.2 centre pivot and traction link
  g = comp('traction_link', [0, 1.0, 0]);
  put(g, rbox(.36, .2, .5, .03), mat(P.link, .5, .5), 0, .76, 0);
  put(g, new THREE.CylinderGeometry(.1, .1, .3, 20), mat(P.link, .6, .4), 0, .86, 0);
  [-.17, .17].forEach(z => put(g, new THREE.BoxGeometry(.9, .06, .06), mat(P.link, .5, .5), 0, .70, z));
  // 5.10 air springs
  g = comp('airspring', [0, 0.85, 0]);
  [-1, 1].forEach(s => {
    put(g, airSpringGeo, mat(P.air, .05, .75), 0, .76, s * .90);
    put(g, new THREE.CylinderGeometry(.24, .24, .02, 24), mat(0x9AA3AD, .8, .4), 0, .97, s * .90);
  });
  // 5.11 dampers (yaw)
  g = comp('damper', [0.25, 0.45, 0]);
  [-1, 1].forEach(s => [-1, 1].forEach(sx => {
    put(g, new THREE.CylinderGeometry(.04, .04, .72, 14), mat(P.damp, .5, .45), sx * .86, .66, s * 1.0, [0, 0, Math.PI / 2]);
    put(g, new THREE.CylinderGeometry(.055, .055, .30, 14), mat(0x20252B, .5, .5), sx * .62, .66, s * 1.0, [0, 0, Math.PI / 2]);
  }));
  // 5.5 wheelsets (spin)
  g = comp('wheelset', [0, -0.55, 0]);
  AX.forEach(ax => {
    const pv = new THREE.Object3D(); pv.userData.id = 'wheelset'; pv.position.set(ax, Y, 0); g.add(pv);
    put(pv, new THREE.CylinderGeometry(.0895, .0895, 1.9, 24), mat(P.axle, .85, .35), 0, 0, 0, [Math.PI / 2, 0, 0]);
    [-1, 1].forEach(s => { const w = put(pv, wheelGeo(s > 0 ? 1 : -1), wheelMat, 0, 0, s * .838); });
    spin.push({ obj: pv });
  });
  // 5.6 discs (spin)
  g = comp('disc', [0, -0.3, 0]);
  AX.forEach(ax => [-1, 1].forEach(s => {
    const pv = new THREE.Object3D(); pv.userData.id = 'disc'; pv.position.set(ax, Y, s * .75); g.add(pv);
    put(pv, discGeo, discMat, 0, 0, 0); spin.push({ obj: pv });
  }));
  // 5.7 calipers
  g = comp('caliper', [0, -0.1, 0]);
  AX.forEach(ax => { const d = Math.sign(ax); [-1, 1].forEach(s => {
    put(g, new THREE.BoxGeometry(.17, .21, .10), mat(P.cal, .6, .5), ax + d * .36, Y, s * .75);
    put(g, new THREE.CylinderGeometry(.045, .045, .12, 14), mat(P.cal === 0x4C5560 ? 0xC9A227 : P.cal, .7, .4), ax + d * .36, Y + .13, s * .75);
  }); });
  // 5.8 axle boxes + WSP sensor
  g = comp('axlebox', [0, -0.75, 0]);
  AX.forEach(ax => [-1, 1].forEach(s => {
    put(g, rbox(.30, .20, .22, .03), mat(P.abox, .6, .5), ax, Y, s * .62);
    put(g, new THREE.CylinderGeometry(.018, .018, .12, 8), mat(0xC9A227, .5, .5), ax + .1, Y + .13, s * .62);
  }));
  // 5.9 primary coil springs
  g = comp('primary', [0, -0.2, 0]);
  AX.forEach(ax => [-1, 1].forEach(s => [-.14, .14].forEach(dx => put(g, helixGeo, mat(P.spring, .6, .4), ax + dx, .69, s * .62))));
  // brake piping and axle earthing (all bogies)
  g = comp('bogie_piping', [0, 0.6, 0]);
  [-1, 1].forEach(s => {
    put(g, new THREE.CylinderGeometry(.014, .014, 2.7, 8), mat(0xB9A27A, .7, .4), 0, .79, s * .36, [0, 0, Math.PI / 2]);
    AX.forEach(ax => { const d = Math.sign(ax); put(g, new THREE.CylinderGeometry(.014, .014, .22, 8), mat(0xB9A27A, .7, .4), ax + d * .36, .70, s * .36 + (s * .39) * 0); put(g, new THREE.TubeGeometry(new THREE.CatmullRomCurve3([new V3(ax + d * .36, .6, s * .36), new V3(ax + d * .36, .55, s * .55), new V3(ax + d * .36, Y + .17, s * .72)]), 14, .016, 6, false), M.rubber, 0, 0, 0); });
  });
  // NIDAAN: axle ends as in the V2 manual, Vol II, p. 201 (ICF drawing TS/MC-0-2-001) and pp. 410-416. Bogie 2 is
  // bogie 1 turned half round, so E flips both x and z. Seen facing the coach's axle-1 end (+x; right is +z):
  //   speed sensors on the right of bogie 1 and the left of bogie 2, one on every axle;
  //   earthing units on the other side: on the inner axle only (axles 2 and 3), on a TC on every axle;
  //   on a DTC the outer axles (1 and 4) carry pulse generators on the earthing side.
  const E = o.bogie === 2 ? -1 : 1, INNER = -1.35 * E, OUTER = 1.35 * E;
  const cableUp = (g, x, z, r) => put(g, new THREE.TubeGeometry(new THREE.CatmullRomCurve3([new V3(x, Y + .07, z * 1.04), new V3(x + .1, Y + .3, z * .93), new V3(x + .1, .8, z * .72)]), 14, r, 6, false), M.rubber, 0, 0, 0);
  g = comp('earthing', [0, -0.5, -0.6 * E]);
  (o.type === 'TC' ? AX : [INNER]).forEach(ax => { put(g, rbox(.16, .16, .14, .03), mat(0x3A3F46, .5, .5), ax, Y, -E); cableUp(g, ax, -E, .012); });
  g = comp('speed_sensor', [0, -0.5, 0.6 * E]);
  AX.forEach(ax => { put(g, new THREE.CylinderGeometry(.045, .045, .12, 12), mat(0x3A3F46, .5, .5), ax, Y, E, [Math.PI / 2, 0, 0]); put(g, new THREE.CylinderGeometry(.03, .03, .04, 10), mat(0x2B6A68, .4, .5), ax, Y, E * 1.07, [Math.PI / 2, 0, 0]); cableUp(g, ax, E, .01); });
  if (o.type === 'DTC') { put(g, new THREE.CylinderGeometry(.075, .075, .16, 16), mat(0x7A838E, .7, .4), OUTER, Y, -E, [Math.PI / 2, 0, 0]); cableUp(g, OUTER, -E, .012); }
  g = comp('anti_roll', [0, 0.5, 0]);
  put(g, new THREE.CylinderGeometry(.035, .035, 1.62, 12), mat(0x7A838E, .8, .4), -.62, .50, 0, [Math.PI / 2, 0, 0]);
  [-1, 1].forEach(s => { put(g, new THREE.BoxGeometry(.06, .3, .045), mat(0x4C5560, .6, .5), -.62, .62, s * .8); put(g, new THREE.CylinderGeometry(.015, .015, .26, 8), mat(0x9AA3AD, .8, .4), -.62, .78, s * .86); put(g, new THREE.CylinderGeometry(.045, .045, .08, 12), mat(0x20252B, .5, .5), -.62, .50, s * .68, [Math.PI / 2, 0, 0]); });
  g = comp('bump_stop', [0, 0.7, 0]);
  [-1, 1].forEach(s => { put(g, rbox(.22, .14, .14, .03), M.rubber, 0, .83, s * .3); put(g, new THREE.BoxGeometry(.26, .04, .2), mat(0x7A838E, .7, .45), 0, .75, s * .3); });
  g = comp('height_valve', [.4, 0.8, 0]);
  [-1, 1].forEach(s => { const x = s * .62, z = s * .62;   // one beside each air spring (pp. 410-416)
    put(g, new THREE.BoxGeometry(.11, .11, .14), mat(0x3A6EA5, .5, .5), x, .88, z); put(g, new THREE.CylinderGeometry(.012, .012, .3, 8), mat(0x9AA3AD, .8, .4), x, .73, z + s * .08); put(g, new THREE.BoxGeometry(.2, .018, .02), mat(0x9AA3AD, .8, .4), x + s * .1, .83, z + s * .04); });
  g = comp('aux_reservoir', [0, 0.9, 0]);
  [-1, 1].forEach(s => put(g, new THREE.CylinderGeometry(.09, .09, .85, 16), mat(0x6F7A86, .75, .4), s * .52, .80, 0, [Math.PI / 2, 0, 0]));
  // primary vertical dampers (axlebox to frame)
  g = comp('primary_damper', [0, 0.35, 0]);
  AX.forEach(ax => { const d = Math.sign(ax); [-1, 1].forEach(s => { const x = ax + d * .2, z = s * .72;
    put(g, new THREE.CylinderGeometry(.045, .045, .18, 14), mat(P.damp, .5, .45), x, .66, z); put(g, new THREE.CylinderGeometry(.02, .02, .14, 10), mat(0x9AA3AD, .85, .3), x, .79, z);
    [.575, .875].forEach(y => put(g, new THREE.CylinderGeometry(.04, .04, .07, 12), M.rubber, x, y, z, [0, 0, Math.PI / 2]));
    put(g, new THREE.BoxGeometry(.08, .1, .05), mat(P.frame, .5, .55), x, .87, z + s * .03); }); });
  // frame lifting lugs
  g = comp('lifting_lug', [0, 1.2, 0]);
  [-1, 1].forEach(sx => [-1, 1].forEach(s => { put(g, rbox(.16, .09, .12, .02), mat(P.frame, .5, .55), sx * 1.5, 1.03, s * .62); put(g, new THREE.TorusGeometry(.04, .014, 8, 16), mat(0x9AA3AD, .8, .4), sx * 1.5, 1.09, s * .62, [0, Math.PI / 2, 0]); }));
  // brake cylinders feeding each caliper
  g = comp('brake_actuator', [0, -0.25, 0]);
  AX.forEach(ax => { const d = Math.sign(ax); [-1, 1].forEach(s => { const x = ax + d * .58, z = s * .75;
    put(g, new THREE.CylinderGeometry(.055, .055, .26, 16), mat(0x3A6EA5, .5, .5), x, Y + .08, z, [0, 0, Math.PI / 2]); put(g, new THREE.CylinderGeometry(.065, .065, .02, 16), mat(0x9AA3AD, .8, .4), x + d * .14, Y + .08, z, [0, 0, Math.PI / 2]);
    put(g, new THREE.CylinderGeometry(.018, .018, .12, 8), mat(0x9AA3AD, .85, .3), ax + d * .46, Y + .08, z, [0, 0, Math.PI / 2]); put(g, new THREE.CylinderGeometry(.02, .02, .08, 8), mat(0xC9A227, .6, .4), x, Y + .17, z);
    put(g, new THREE.TubeGeometry(new THREE.CatmullRomCurve3([new V3(x, Y + .2, z), new V3(x, Y + .3, z - s * .08), new V3(ax + d * .36, .6, s * .55)]), 12, .012, 6, false), M.rubber, 0, 0, 0); }); });
  // ride-quality accelerometers on the frame
  g = comp('bogie_accel', [0, 1.0, 0]);
  [[.3, 0], [-.3, .45]].forEach(([x, z]) => { put(g, rbox(.1, .06, .1, .015), mat(0x2B4C7E, .4, .5), x, .84, z); [-1, 1].forEach(k => put(g, new THREE.CylinderGeometry(.01, .01, .02, 6), mat(0x9AA3AD, .8, .4), x + k * .04, .88, z)); });
  put(g, new THREE.TubeGeometry(new THREE.CatmullRomCurve3([new V3(.3, .87, 0), new V3(.1, .9, .25), new V3(-.3, .87, .45)]), 14, .008, 6, false), M.rubber, 0, 0, 0);
  // axle-bearing temperature probes (hot-box detection)
  g = comp('hot_box', [0, -0.6, 0]);
  AX.forEach(ax => [-1, 1].forEach(s => { put(g, new THREE.CylinderGeometry(.014, .014, .09, 8), mat(0xD33F33, .4, .5), ax - .1, Y + .15, s * .62); put(g, new THREE.BoxGeometry(.06, .02, .04), mat(0xE9ECEF, 0, .6), ax - .1, Y + .105, s * .62);
    put(g, new THREE.TubeGeometry(new THREE.CatmullRomCurve3([new V3(ax - .1, Y + .2, s * .62), new V3(ax - .14, .7, s * .6), new V3(ax - .14, .84, s * .52)]), 10, .007, 6, false), M.rubber, 0, 0, 0); }));
  // cable tray and junction box
  g = comp('bogie_cable', [0, 0.8, 0]);
  [-1, 1].forEach(s => { put(g, new THREE.BoxGeometry(2.0, .03, .12), mat(0x59626C, .6, .5), 0, .88, s * .46); [-1, 1].forEach(k => put(g, new THREE.BoxGeometry(2.0, .05, .01), mat(0x59626C, .6, .5), 0, .905, s * .46 + k * .06)); for (let x = -.9; x <= .9; x += .3) put(g, new THREE.BoxGeometry(.015, .03, .13), mat(0x3E4650, .6, .5), x, .89, s * .46);
    put(g, new THREE.TubeGeometry(new THREE.CatmullRomCurve3([new V3(-.9, .9, s * .46), new V3(0, .91, s * .46 + .01), new V3(.9, .9, s * .46)]), 20, .014, 6, false), M.rubber, 0, 0, 0); });
  put(g, rbox(.2, .12, .14, .02), mat(0x4F5B6B, .5, .5), 0, .96, .46); [-1, 1].forEach(k => put(g, new THREE.CylinderGeometry(.015, .015, .08, 8), mat(0x20252B, .5, .5), k * .06, .96, .55, [Math.PI / 2, 0, 0]));
  // 5.3 motors + 5.4 gear drives (point-symmetric diagonal layout) - motor bogies only
  const gm = comp('motor', [0, 0.3, 0]), gg = comp('gearbox', [0, 0.1, 0]), gt = o.trailer ? null : comp('motor_tbox', [0, 1.3, 0.4]), gc = o.trailer ? null : comp('motor_coupling', [0, 0.2, -0.7]), gf = o.trailer ? null : comp('motor_fan', [0, 0.1, 0.8]), go = o.trailer ? null : comp('gear_oil', [0, -0.3, -0.7]);
  if (o.trailer) { root.remove(gm, gg); comps.splice(comps.findIndex(c => c.id === 'motor'), 2); }
  else AX.forEach(ax => {
    const d = Math.sign(ax), mx = ax - d * .5, mz = d * .2, gz = -d * .42, zc = (mz - d * .31 + gz + d * .11) / 2;
    put(gm, new THREE.CylinderGeometry(.27, .27, .62, 28), mat(P.motor, .45, .55), mx, Y, mz, [Math.PI / 2, 0, 0]);
    for (let i = -2; i <= 2; i++) put(gm, new THREE.CylinderGeometry(.285, .285, .018, 28), mat(P.motor, .45, .55), mx, Y, mz + i * .11, [Math.PI / 2, 0, 0]);
    put(gt, rbox(.32, .2, .3, .04), mat(0x30363D, .4, .6), mx, Y + .36, mz); put(gt, new THREE.CylinderGeometry(.045, .045, .12, 12), M.rubber, mx, Y + .5, mz);
    put(gt, new THREE.TubeGeometry(new THREE.CatmullRomCurve3([new V3(mx, Y + .55, mz), new V3(mx + d * .1, Y + .75, mz), new V3(mx + d * .12, 1.0, mz * .5)]), 16, .03, 8, false), M.rubber, 0, 0, 0);
    put(gc, new THREE.CylinderGeometry(.13, .13, .1, 24), mat(0x7A838E, .8, .4), mx, Y, zc, [Math.PI / 2, 0, 0]);
    [-.045, .045].forEach(dz => put(gc, new THREE.CylinderGeometry(.16, .16, .016, 24), mat(0x9AA3AD, .8, .4), mx, Y, zc + dz, [Math.PI / 2, 0, 0]));
    for (let k = 0; k < 8; k++) { const a = k * TAU / 8; put(gc, new THREE.CylinderGeometry(.012, .012, .12, 6), mat(0x20252B, .6, .5), mx + Math.cos(a) * .14, Y + Math.sin(a) * .14, zc, [Math.PI / 2, 0, 0]); }
    put(gg, new THREE.CylinderGeometry(.26, .26, .22, 36), mat(P.gear, .7, .42), ax, Y, gz, [Math.PI / 2, 0, 0]);
    put(gg, new THREE.CylinderGeometry(.16, .16, .22, 28), mat(P.gear, .7, .42), mx, Y, gz, [Math.PI / 2, 0, 0]);
    put(gg, rbox(.55, .26, .22, .06), mat(P.gear, .7, .42), (mx + ax) / 2, Y, gz);
    put(gg, new THREE.CylinderGeometry(.09, .09, .22, 18), mat(0x5D6670, .8, .4), mx, Y, zc, [Math.PI / 2, 0, 0]);
    put(gg, new THREE.BoxGeometry(.05, .5, .05), mat(0x4C5560, .6, .5), ax - d * .12, Y + .35, gz); // reaction rod
    const nz = mz + d * .34;                                                    // motor cooling-air inlet at the non-drive end
    put(gf, new THREE.CylinderGeometry(.24, .24, .06, 28), mat(P.motor, .45, .55), mx, Y, nz, [Math.PI / 2, 0, 0]); put(gf, new THREE.CylinderGeometry(.17, .17, .02, 24), mat(0x1B2027, .3, .7), mx, Y, nz + d * .04, [Math.PI / 2, 0, 0]);
    for (let k = 0; k < 10; k++) { const a = k * TAU / 10; put(gf, new THREE.BoxGeometry(.13, .02, .012), mat(0x3A3F46, .5, .5), mx + Math.cos(a) * .1, Y + Math.sin(a) * .1, nz + d * .055, [0, 0, a]); }
    put(gf, new THREE.CylinderGeometry(.03, .03, .02, 8), mat(0x9AA3AD, .8, .4), mx, Y, nz + d * .06, [Math.PI / 2, 0, 0]);
    const gzo = -d * .535;                                                      // gear case: breather, sight glass, drain plug, cover bolts
    put(go, new THREE.CylinderGeometry(.015, .015, .1, 8), mat(0x9AA3AD, .8, .4), ax - .1, Y + .31, gz); put(go, new THREE.CylinderGeometry(.03, .03, .03, 10), mat(0xC9A227, .6, .4), ax - .1, Y + .375, gz);
    put(go, new THREE.CylinderGeometry(.04, .04, .02, 18), mat(0x9FD3E8, .1, .2), ax + .12, Y - .1, gzo, [Math.PI / 2, 0, 0]); put(go, new THREE.CylinderGeometry(.055, .055, .012, 18), mat(0x20252B, .6, .5), ax + .12, Y - .1, gzo + d * .004, [Math.PI / 2, 0, 0]);
    put(go, new THREE.CylinderGeometry(.026, .026, .03, 6), mat(0x20252B, .6, .5), ax, Y - .275, gz);
    for (let k = 0; k < 10; k++) { const a = k * TAU / 10; put(go, new THREE.CylinderGeometry(.012, .012, .014, 6), mat(0x4C5560, .7, .4), ax + Math.cos(a) * .23, Y + Math.sin(a) * .23, gzo, [Math.PI / 2, 0, 0]); }
  });
  return { comps, spin };
}

/* ───────────────────────── nose geometry (DTC) ───────────────────────── */
// NIDAAN 2026-12-22: shortened from 3.9 m and re-profiled. The old long, low, flat hood ending in a tall flat face read
// as a bullet train; the Vande Bharat front is a big raked windscreen set well forward, then a short rounded chin.
const NOSE = { x0: 8.3, L: 3.2 };                         // straight tube ends at x0; tip at x0 + L (short, blunt nose as in the photographs)
const TIP = NOSE.x0 + NOSE.L;
const sp = (v, e) => Math.sign(v) * Math.pow(Math.abs(v), e);
function pchip(xs, ys, flat0) {                            // monotone cubic through key points
  const n = xs.length, d = [], m = [];
  for (let i = 0; i < n - 1; i++) d[i] = (ys[i + 1] - ys[i]) / (xs[i + 1] - xs[i]);
  m[0] = flat0 ? 0 : d[0]; m[n - 1] = d[n - 2];
  for (let i = 1; i < n - 1; i++) m[i] = d[i - 1] * d[i] <= 0 ? 0 : 2 / (1 / d[i - 1] + 1 / d[i]);
  return x => { let i = 0; while (i < n - 2 && x > xs[i + 1]) i++; const h = xs[i + 1] - xs[i], t = (x - xs[i]) / h, t2 = t * t, t3 = t2 * t; return (2 * t3 - 3 * t2 + 1) * ys[i] + (t3 - 2 * t2 + t) * h * m[i] + (-2 * t3 + 3 * t2) * ys[i + 1] + (t3 - t2) * h * m[i + 1]; };
}
const fYT = pchip([0, .08, .22, .40, .60, .75, .88, 1], [4.06, 4.0, 3.75, 3.15, 2.45, 2.15, 1.85, 1.5], true);   // roof dome, raked windscreen, rounded chin rolling down to a low tip
const fYB = pchip([0, .3, .7, 1], [1.0, 1.0, .80, .55], true);                                              // belly rising to the cattle-guard
const fHW = pchip([0, .35, .65, .85, 1], [1.62, 1.57, 1.42, 1.12, .82], true);                              // plan: wide, then rounding in
const fBL = pchip([0, .14, .36, .60, .76, .90, 1], [-.64, -.1, .85, .85, .55, .05, -.30], true);            // upper edge of the blue cheek swoosh (y_rel)
function nsec(t) {
  const yt = fYT(t), yb = fYB(t);
  return { x: NOSE.x0 + NOSE.L * t, hw: fHW(t), yc: (yt + yb) / 2, hh: (yt - yb) / 2, n: 6.5 - 3.8 * Math.pow(t, 1.3), yb, yt };
}
const nP = (t, th) => { const s = nsec(t), e = 2 / s.n; return [s.x, s.yc + s.hh * sp(Math.sin(th), e), s.hw * sp(Math.cos(th), e)]; };
const nSide = (t, r, sg) => { const s = nsec(t); return [s.x, s.yc + s.hh * r, sg * s.hw * Math.pow(Math.max(0, 1 - Math.pow(Math.abs(r), s.n)), 1 / s.n)]; };
const nTop = (t, zr) => { const s = nsec(t); return [s.x, s.yc + s.hh * Math.pow(Math.max(0, 1 - Math.pow(Math.abs(zr), s.n)), 1 / s.n), s.hw * zr]; };
function loft(f, nt, np, t0, t1, p0, p1, scale) {
  const pos = [], idx = [];
  for (let i = 0; i <= nt; i++) for (let j = 0; j <= np; j++) {
    const t = t0 + (t1 - t0) * i / nt, p = p0 + (p1 - p0) * j / np, q = f(t, p);
    if (scale && scale !== 1) { const s = nsec(t); q[1] = s.yc + (q[1] - s.yc) * scale; q[2] *= scale; }
    pos.push(q[0], q[1], q[2]);
  }
  for (let i = 0; i < nt; i++) for (let j = 0; j < np; j++) { const a = i * (np + 1) + j, b = a + 1, c = a + np + 1, d = c + 1; idx.push(a, c, b, b, c, d); }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setIndex(idx); g.computeVertexNormals(); return g;
}
function noseCap(t, n) {
  const pos = [], idx = [], s = nsec(t); pos.push(s.x, s.yc, 0);
  for (let j = 0; j <= n; j++) { const q = nP(t, -Math.PI / 2 + TAU * j / n); pos.push(q[0], q[1], q[2]); }
  for (let j = 1; j <= n; j++) idx.push(0, j, j + 1);
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setIndex(idx); g.computeVertexNormals(); return g;
}
/* put a mesh on the nose surface, aligned to it: f(t,p) is the surface function, off pushes outwards, rz spins about the normal */
function orient(m, f, t, p, off, rz) {
  const e = 1e-3, A = new V3(...f(t, p)), dT = new V3(...f(Math.min(1, t + e), p)).sub(new V3(...f(Math.max(0, t - e), p))), dP = new V3(...f(t, p + e)).sub(new V3(...f(t, p - e)));
  const n = new V3().crossVectors(dT, dP).normalize(), s = nsec(t);
  if (n.dot(A.clone().sub(new V3(s.x, s.yc, 0))) < 0) n.negate();
  const x = dP.clone().sub(n.clone().multiplyScalar(dP.dot(n))).normalize(), y = new V3().crossVectors(n, x);
  m.position.copy(A).addScaledVector(n, off || 0); m.quaternion.setFromRotationMatrix(new THREE.Matrix4().makeBasis(x, y, n)); if (rz) m.rotateZ(rz);
  return m;
}

/* ───────────────────────── identification decals (they redraw when you edit the numbers) ───────────────────────── */
const decals = [];
const HI = "'Noto Sans Devanagari','Nirmala UI','Mangal','Kohinoor Devanagari',sans-serif";
const inkCol = () => state.mode === 'saffron' ? '#FFF6EA' : '#1B2A5C';
const ZONES = { NR: 'उरे', WR: 'परे', CR: 'मरे', SR: 'दरे', ER: 'पूरे' };
const coachNo = n => state.base + n - 1;
const coachCode = () => coachLabel(state.pos);   // NIDAAN: the painted label of the place
function mkDecal(w, h, draw) { const t = tex(w, h, () => {}); const d = { tex: t, cv: t.image, draw }; decals.push(d); return d; }
function redrawDecals() { decals.forEach(d => { const c = d.cv.getContext('2d'); c.clearRect(0, 0, d.cv.width, d.cv.height); d.draw(c, d.cv.width, d.cv.height); d.tex.needsUpdate = true; }); }
const decalMat = d => new THREE.MeshStandardMaterial({ map: d.tex, transparent: true, roughness: .5, metalness: 0, polygonOffset: true, polygonOffsetFactor: -2, depthWrite: false });
const fitText = (c, s, px, maxW, font, x, y) => { c.font = font.replace('#', px); let w = c.measureText(s).width; if (w > maxW) { c.font = font.replace('#', Math.floor(px * maxW / w)); } c.fillText(s, x, y); };
function ledDraw(c, w, h) { c.fillStyle = '#05080C'; c.fillRect(0, 0, w, h); c.fillStyle = '#FFB000'; c.textBaseline = 'middle'; fitText(c, state.trainNo + '  ' + state.dest, 34, w - 36, '700 #px Arial', 18, h / 2 + 2); }
function ledSideDraw(c, w, h) { c.fillStyle = '#05080C'; c.fillRect(0, 0, w, h); c.fillStyle = '#FFB000'; c.textBaseline = 'middle'; fitText(c, coachCode() + '  Vande Bharat', 36, w - 36, '700 #px Arial', 22, h / 2 + 2); }   // as on the real boards: "C6  Vande Bharat"
function zoneDraw(c, w, h) { c.fillStyle = '#26303F'; c.textBaseline = 'middle'; c.font = `700 ${h * .62}px ${HI}`; c.fillText(ZONES[state.zone], 6, h * .52); const x = 12 + c.measureText(ZONES[state.zone]).width; c.font = `600 ${h * .56}px Inter, Arial, sans-serif`; c.fillText(state.zone, x + 8, h * .52); const x2 = x + 16 + c.measureText(state.zone).width; c.font = `600 ${h * .56}px Inter, Arial, sans-serif`; try { c.letterSpacing = '2px'; } catch (e) { } c.fillText(coachNo(state.pos), x2 + 8, h * .52); }
function logoDraw(c, w, h) {                           // "वंदे भारत EXPRESS" word-mark with a swoosh, after the real side logo
  c.textBaseline = 'middle'; c.fillStyle = inkCol(); c.font = `700 ${h * .5}px ${HI}`; c.fillText('वन्दे भारत', 8, h * .38); const tw = c.measureText('वन्दे भारत').width;
  c.lineWidth = h * .075; c.lineCap = 'round'; c.strokeStyle = '#D9382B'; c.beginPath(); c.moveTo(6, h * .74); c.quadraticCurveTo(tw * .6, h * .98, tw + 8, h * .5); c.stroke();
  c.strokeStyle = inkCol(); c.beginPath(); c.moveTo(6, h * .8); c.quadraticCurveTo(tw * .6, h * 1.04, tw + 12, h * .56); c.stroke();
  c.fillStyle = inkCol(); c.font = `700 ${h * .2}px Inter, Arial, sans-serif`; try { c.letterSpacing = (h * .05) + 'px'; } catch (e) { } c.fillText('EXPRESS', tw * .36, h * .84);
}
function irDraw(c, w, h) { c.fillStyle = inkCol(); c.textBaseline = 'middle'; try { c.letterSpacing = (h * .16) + 'px'; } catch (e) { } fitText(c, 'INDIAN RAILWAYS', h * .8, w - 10, '700 #px Inter, Arial, sans-serif', 4, h * .5); }

/* ───────────────────────── main coach ───────────────────────── */
let coachGroup, oheRoot, oheParts = [], ohePicks = [], pan = null, seatParts = {};
function clearCoach() {
  parts.length = 0; picks.length = 0; spinners.length = 0; fans.length = 0; decals.length = 0; lamps.length = 0; lights.length = 0; glows.length = 0; flashRefs.length = 0; markerRefs.mats.length = 0; markerRefs.glows.length = 0; pan = null; seatParts = {}; edgesBuilt = false;
  while (coachGroup.children.length) { const o = coachGroup.children[coachGroup.children.length - 1]; coachGroup.remove(o); o.traverse(m => { if (m.geometry) m.geometry.dispose(); }); }
}
function buildCoach(type) {
  const isD = type === 'DTC', isT = type === 'TC', isM = type === 'MC', isN = type === 'NDTC';
  const XF = isD ? NOSE.x0 : 11.55, ends = isD ? [-1] : [-1, 1];
  const dk = (c, m = .6, r = .5) => std(c, m, r), add = addMesh, SIDES = [1, -1];
  const ledD = mkDecal(512, 64, ledDraw), ledS = mkDecal(512, 64, ledSideDraw), zoneD = mkDecal(640, 64, zoneDraw), logoD = mkDecal(720, 150, logoDraw), irD = mkDecal(900, 60, irDraw);
  let g;

  /* ── L1 roof ── */
  const AT = PLACE[type], [h0, h1] = AT.high, FL = isT ? POCKET : -11.55;
  g = newPart('roof_skin', [0, 5.0, 0]);                       // NIDAAN: high between the AC units, low under them
  add(g, exX(roofShape(), h0, h1 - h0), M.roof); [h0, h1 - .05].forEach(x => add(g, exX(roofCap(), x, .05), M.roof));
  [[FL, h0], [h1, XF]].forEach(([a, b]) => add(g, exX(roofShape(LOW), a, b - a), M.roof));
  if (isD) add(g, exX(roofCap(), XF - .05, .05), M.roof);
  SIDES.forEach(s => add(g, new THREE.BoxGeometry(XF + 11.2, .03, .035), M.steel, (XF - 11.4) / 2, 3.625, s * 1.375));
  g = newPart('antenna', [0, 6.6, 0]); const an = isT ? 4 : 0;
  add(g, new THREE.CylinderGeometry(.03, .13, .1, 4), dk(0xE5E8EB, .3, .4), an - 6.2, 4.11, 0, [0, Math.PI / 4, 0]);     // GPS / Wi-Fi fin
  add(g, new THREE.SphereGeometry(.09, 12, 8, 0, TAU, 0, Math.PI / 2), dk(0xD6DADF, .3, .4), an - 5.6, 4.06, .3);
  add(g, new THREE.CylinderGeometry(.03, .13, .1, 4), dk(0xE5E8EB, .3, .4), an - 4.9, 4.11, -.35, [0, -Math.PI / 5, 0]);
  add(g, new THREE.CylinderGeometry(.008, .012, .38, 8), dk(0x20252B, .4, .5), an - 5.2, 4.2, -.45);
  g = newPart('roof_frame', [0, 4.2, 0]);
  for (let x = -10.8; x <= Math.min(10.81, XF - .5); x += 1.8) if (!(isT && x < POCKET)) add(g, new THREE.BoxGeometry(.08, .10, 2.7), std(0x7C8793, .7, .5), x, 3.58, 0);
  // NIDAAN: two units per coach, sunk into the low roof near each end; condenser and fans at the outer end, air inlet at the inner end
  AT.ac.forEach(([a, b]) => {
    const d = Math.sign(b - a), cl = 1.55, il = Math.abs(b - a) - cl - .03, x = b - d * cl / 2, xi = a + d * il / 2;
    g = newPart('rmpu', [0, 6.4, 0]);
    add(g, rbox(cl, .3, 1.9, .1, .03), std(0xC9CED4, .5, .45), x, 3.89, 0); add(g, rbox(cl + .02, .05, 1.94, .02, .01), std(0x3B4047, .5, .5), x, 4.055, 0);
    [-.45, .45].forEach(z => {
      const f = add(g, new THREE.CylinderGeometry(.3, .3, .02, 28), std(0x6E7680, .6, .5), x, 4.085, z); f.userData.fan = true; fans.push(f);
      for (let k = 0; k < 2; k++) { const w = add(g, new THREE.BoxGeometry(.54, .012, .07), std(0x2A2E33, .4, .6), 0, .012, 0, [0, k * Math.PI / 2, 0], { noShadow: true }); w.userData.blade = true; f.add(w); }
    });
    SIDES.forEach(s => { for (let i = 0; i < 4; i++) add(g, new THREE.BoxGeometry(1.35, .02, .02), std(0x6E7680, .6, .5), x, 3.82 + i * .05, s * .955, null, { noShadow: true }); });
    bake(g);
    g = newPart('roof_inlet', [0, 5.9, 0]);
    add(g, rbox(il, .24, 1.8, .06, .02), std(0xBCC3CA, .5, .5), xi, 3.86, 0);
    for (let i = 0; i < 6; i++) add(g, new THREE.BoxGeometry(.02, .05, 1.5), std(0x4B535B, .5, .5), xi + (i - 2.5) * .13, 4.0, 0, null, { noShadow: true });
    bake(g);
  });
  if (isD) { g = newPart('rmpu', [0, 6.4, 0]); add(g, rbox(.86, .28, 1.4, .08, .02), std(0xC9CED4, .5, .45), 7.72, 3.9, 0); for (let i = 0; i < 6; i++) add(g, new THREE.BoxGeometry(.05, .02, 1.1), std(0x4B535B, .5, .5), 7.45 + i * .1, 4.045, 0, null, { noShadow: true }); bake(g); }   // the cab's own AC unit
  g = parts.find(p => p.id === 'roof_inlet').g;                // emergency-brake (alarm) indication lamp: on the side wall above a small window
  SIDES.forEach(s => { const x = isD ? 5.93 : -9.0; add(g, new THREE.CylinderGeometry(.13, .13, .04, 20), std(0x8D959E, .5, .5), x, 3.24, s * 1.63, [Math.PI / 2, 0, 0], { noShadow: true }); const l = add(g, new THREE.SphereGeometry(.1, 16, 8), new THREE.MeshBasicMaterial({ color: C(0xFF3B30) }), x, 3.24, s * 1.65, null, { noShadow: true }); l.scale.z = .5; });
  g = newPart('roof_cable', [0, 5.5, 0]);
  const ht = pts => add(g, new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts.map(p => new V3(...p)), false, 'catmullrom', .2), 40, .035, 8, false), M.rubber, 0, 0, 0);
  if (!isT) ht([[-11.45, 3.73, -1.16], [h0 - .15, 3.73, -1.16], [h0 + .15, 3.84, -1.16], [h1 - .15, 3.84, -1.16], ...(isD ? [] : [[h1 + .15, 3.73, -1.16], [11.45, 3.73, -1.16]])]);

  if (isT) {
    // NIDAAN: everything at 25 kV stands in a low pocket at the electrical-panel end. The pocket and the pantograph are placed from ICF's
    // layout; the order of the smaller items inside it cannot be read there and is approximate.
    g = newPart('low_roof', [0, 5.6, 0]);
    add(g, exX(roofShape(LOW), -11.55, POCKET + 11.55), M.roof);
    add(g, rbox(4.0, .07, .55, .03), dk(0xB4BBC2, .7, .4), -9.3, 3.5, 0);
    g = newPart('pantograph', [0, 7.4, 0]); g.userData.id = 'pantograph';
    const y0 = 4.2, A = new V3(-8.9, y0, 0), L = 1.35, mx = dk(0xB6BDC5, .85, .35), blk = dk(0x20252B, .5, .5), ins = new THREE.MeshStandardMaterial({ color: C(0x9A5B2E), metalness: .1, roughness: .35 });
    const post = (x, y, z, h, r = .06) => { add(g, new THREE.CylinderGeometry(r, r * 1.2, h, 10), ins, x, y + h / 2, z); for (let k = 0, n = Math.round(h / .08); k < n; k++) add(g, new THREE.CylinderGeometry(r * 1.7, r * 1.7, .015, 14), ins, x, y + .05 + k * .08, z); };   // ribbed post insulator
    add(g, new THREE.BoxGeometry(1.5, .08, .9), blk, -8.45, y0 - .05, 0);
    [-9.0, -7.9].forEach(x => [-.4, .4].forEach(z => post(x, 3.77, z, .34, .07)));
    add(g, new THREE.CylinderGeometry(.11, .11, .26, 14), dk(0x3A6EA5, .5, .5), A.x, y0 + .08, .25, [Math.PI / 2, 0, 0]);      // raising air bag
    const lower = add(g, new THREE.BoxGeometry(1, .09, .16), mx, 0, 0, 0), upper = add(g, new THREE.BoxGeometry(1, .06, .09), mx, 0, 0, 0), knee = add(g, new THREE.CylinderGeometry(.07, .07, .22, 14), blk, 0, 0, 0, [Math.PI / 2, 0, 0]);
    const rod = add(g, new THREE.BoxGeometry(1, .025, .025), mx, 0, 0, 0);
    const headG = new THREE.Group(); headG.userData.id = 'pantograph'; g.add(headG);
    add(headG, new THREE.BoxGeometry(.1, .04, 1.95), mx, 0, 0, 0);
    [-.44, .44].forEach(z => add(headG, new THREE.BoxGeometry(.06, .028, .84), dk(0x15181C, .2, .8), 0, .034, z));
    [-1, 1].forEach(s => add(headG, new THREE.BoxGeometry(.06, .03, .22), mx, 0, .01, s * 1.04, [s * .5, 0, 0]));
    const limb = (m, p0, p1) => { m.position.set((p0.x + p1.x) / 2, (p0.y + p1.y) / 2, 0); m.scale.x = p0.distanceTo(p1); m.rotation.z = Math.atan2(p1.y - p0.y, p1.x - p0.x); };
    pan = { k: 1, set(k) { const a = .16 + .54 * k, b = .12 + .21 * k, K = new V3(A.x + L * Math.cos(a), A.y + L * Math.sin(a), 0), H = new V3(K.x - L * Math.cos(b), K.y + L * Math.sin(b), 0); limb(lower, A, K); limb(upper, K, H); knee.position.copy(K); headG.position.set(H.x, H.y + .03, 0); limb(rod, new V3(A.x + .2, A.y + .02, 0), new V3(H.x, H.y - .06, 0)); rod.position.z = -.22; this.k = k; } };
    pan.set(state.panto ? 1 : 0);
    g = newPart('vcb', [0, 6.2, 0]);                              // lies across the coach
    [-.42, .42].forEach(z => post(-10.7, 3.77, z, .32, .07)); add(g, new THREE.CylinderGeometry(.2, .2, 1.2, 20), dk(0xB9BEC4, .5, .45), -10.7, 4.27, 0, [Math.PI / 2, 0, 0]);
    [-.6, .6].forEach(z => { add(g, new THREE.CylinderGeometry(.22, .22, .04, 20), dk(0x7C8793, .7, .4), -10.7, 4.27, z, [Math.PI / 2, 0, 0]); add(g, new THREE.SphereGeometry(.06, 10, 8), mx, -10.7, 4.27, z * 1.12); });
    bake(g);
    g = newPart('surge_arrester', [0, 6.0, 0]);
    add(g, new THREE.CylinderGeometry(.09, .09, .06, 12), blk, -10.2, 3.8, .55);
    for (let k = 0; k < 9; k++) add(g, new THREE.CylinderGeometry(.1, .1, .02, 14), dk(0x8F959C, .1, .5), -10.2, 3.87 + k * .055, .55);
    add(g, new THREE.CylinderGeometry(.045, .045, .5, 10), dk(0x7A8087, .1, .5), -10.2, 4.07, .55); add(g, new THREE.SphereGeometry(.06, 10, 8), mx, -10.2, 4.39, .55); bake(g);
    g = newPart('roof_pt', [0, 6.2, 0]);
    add(g, new THREE.BoxGeometry(.3, .1, .3), blk, -10.2, 3.83, -.05); post(-10.2, 3.88, -.05, .48, .065); add(g, new THREE.SphereGeometry(.06, 10, 8), mx, -10.2, 4.4, -.05); bake(g);
    g = newPart('roof_isolator', [0, 6.0, 0]);
    add(g, new THREE.BoxGeometry(.9, .08, .3), blk, -9.65, 3.8, -.75); [-9.95, -9.35].forEach(x => post(x, 3.84, -.75, .34, .055));
    add(g, new THREE.BoxGeometry(.66, .03, .05), mx, -9.65, 4.2, -.75, [0, 0, .12]); add(g, new THREE.SphereGeometry(.045, 8, 6), mx, -9.95, 4.2, -.75); bake(g);
    g = parts.find(p => p.id === 'roof_cable').g;
    const cab = pts => add(g, new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts.map(p => new V3(...p))), 24, .028, 8, false), M.rubber, 0, 0, 0);
    cab([[-9.05, 4.2, .3], [-9.6, 4.36, .45], [-10.2, 4.41, .55], [-10.7, 4.28, .68]]); cab([[-10.2, 4.41, .55], [-10.35, 4.45, .25], [-10.2, 4.42, -.05]]);
    cab([[-10.7, 4.28, -.68], [-10.3, 4.32, -.78], [-9.95, 4.21, -.75]]);
    ht([[-9.35, 4.18, -.75], [-9.0, 3.95, -1.0], [-8.6, 3.73, -1.16], [h0 - .15, 3.73, -1.16], [h0 + .15, 3.84, -1.16], [h1 - .15, 3.84, -1.16], [h1 + .15, 3.73, -1.16], [11.45, 3.73, -1.16]]);
    ht([[-8.9, 3.73, -1.16], [-9.6, 3.72, -1.16], [-10.6, 3.72, -1.16], [-11.45, 3.73, -1.16]]);
    /* the OHE masts now belong to the scrolling scenery (see buildTrack) */
  }

  /* ── L2 shell ── */
  g = newPart('shell', [0, 3.4, 0]);
  const nb = AT.bays, dX = AT.door, bl = XF + 11.55, bc = (XF - 11.55) / 2, inn = x => x > 0 ? -1 : 1;   // inn: from a door towards the saloon
  const wins = [...Array(nb)].map((_, i) => [-6.86 + i * 1.96, 1.5]).concat(AT.small.map(x => [x, .6])).sort((a, b) => a[0] - b[0]); let sx = -11.55;
  wins.forEach(([x, w]) => { const a = x - w / 2; add(g, exX(tubeShape(1.0, 3.6), sx, a - sx), M.white); add(g, exX(tubeShape(1.0, 2.05), a, w), M.white); add(g, exX(tubeShape(2.95, 3.6), a, w), M.white); sx = a + w; });
  add(g, exX(tubeShape(1.0, 3.6), sx, XF - sx), M.white);
  SIDES.forEach(s => {
    add(g, new THREE.BoxGeometry(bl, .07, .008), M.pin, bc, 1.5, s * 1.6245);
    add(g, new THREE.BoxGeometry(bl, .26, .008), M.blue, bc, 1.2, s * 1.6);
    add(g, new THREE.BoxGeometry(bl, .09, .008), M.pin, bc, 3.02, s * 1.6245);
    add(g, new THREE.BoxGeometry(bl, .03, .01), M.pin, bc, 1.07, s * 1.6245);
    add(g, new THREE.BoxGeometry(bl, .13, .008), M.blue, bc, 3.52, s * 1.6215);
    dX.forEach(x => add(g, new THREE.BoxGeometry(1.3, 2.3, .008), M.door, x, 2.38, s * 1.6245));
  });
  g = newPart('windows', [0, 3.4, 0.9]); const gW = g; g = newPart('windows', [0, 3.4, -0.9]); const gW2 = g;
  [[gW, 1], [gW2, -1]].forEach(([gr, s]) => {
    wins.forEach(([x, w]) => {
      [[w + .08, .04, 0, .47], [w + .08, .04, 0, -.47], [.04, .98, w / 2 + .02, 0], [.04, .98, -w / 2 - .02, 0]].forEach(([ww, h, dx, dy]) => add(gr, new THREE.BoxGeometry(ww, h, .03), M.rubber, x + dx, 2.5 + dy, s * 1.606, null, { noShadow: true }));   // gasket frame: the saloon shows through the glass
      add(gr, new THREE.BoxGeometry(w, .9, .03), M.glass, x, 2.5, s * 1.622, null, { noShadow: true });
      [1.99, 2.97].forEach(y => add(gr, new THREE.BoxGeometry(w + .02, .02, .04), std(0x9AA3AD, .8, .3), x, y, s * 1.622, null, { noShadow: true }));
    });
    bake(gr);
  });
  const dA = newPart('doors', [0, 3.4, 1.4]), dB = newPart('doors', [0, 3.4, -1.4]);
  [[dA, 1], [dB, -1]].forEach(([gr, s]) => dX.forEach(x => {
    add(gr, new THREE.BoxGeometry(1.06, 2.04, .04), std(0x1C2530, .6, .5), x, 2.34, s * 1.6);
    add(gr, new THREE.BoxGeometry(1.0, 1.98, .05), M.door, x, 2.34, s * 1.625);
    add(gr, new THREE.BoxGeometry(.38, .76, .055), M.glass, x, 2.62, s * 1.63, null, { noShadow: true });                       // NIDAAN: one leaf with one window, as on ICF's layout
    add(gr, new THREE.BoxGeometry(.04, .2, .06), M.steel, x - inn(x) * .36, 2.55, s * 1.64);
    add(gr, new THREE.BoxGeometry(.86, .05, .26), std(0x6C757F, .7, .45), x, 1.3, s * 1.72);
    add(gr, new THREE.BoxGeometry(.8, .012, .18), new THREE.MeshBasicMaterial({ color: C(0xFFF2C8) }), x, 1.34, s * 1.74, null, { noShadow: true });
    add(gr, new THREE.CylinderGeometry(.018, .018, 1.0, 8), M.steel, x + inn(x) * .6, 1.9, s * 1.68);
  }));
  if (isM) {
    const tA = newPart('tm_duct', [0, 3.4, .5]), tB = newPart('tm_duct', [0, 3.4, -.5]);
    [[tA, 1], [tB, -1]].forEach(([gr, s]) => [-7.6, 8.1].forEach(x => {      // NIDAAN: a low filter in the side wall over each bogie, with a duct behind it
      add(gr, new THREE.BoxGeometry(.9, .36, .03), std(0x20373A, .5, .5), x, 1.62, s * 1.635);
      for (let i = 0; i < 6; i++) add(gr, new THREE.BoxGeometry(.86, .015, .045), std(0x6E7B80, .6, .45), x, 1.49 + i * .052, s * 1.64, null, { noShadow: true });
      add(gr, new THREE.BoxGeometry(.65, .55, .2), std(0x5E8F8B, .5, .5), x, 1.62, s * 1.46);
    }));
  }
  ends.forEach(e => {
    g = newPart('end_wall', [e * 0.9, 3.0, 0]);
    add(g, new THREE.BoxGeometry(.22, .30, 3.0), std(0x59626C, .6, .5), e * 11.45, 1.15, 0);
    add(g, new THREE.BoxGeometry(.06, 2.3, .8), std(0x39414A, .6, .5), e * 11.5, 2.55, 0);
    g = newPart('gangway', [e * 1.6, 3.2, 0]);
    for (let i = 0; i < 7; i++) {
      const sc = 1 - i * .012, sh = rrectShape(3.0 * sc, 2.55 * sc, .32); sh.holes.push(new THREE.Path(rrectShape(2.8 * sc, 2.35 * sc, .28).getPoints(12)));
      add(g, exX(sh, e > 0 ? 11.55 + i * .06 : -11.55 - i * .06 - .05, .05), std(i % 2 ? 0x3A3F46 : 0x4A5058, .2, .8), 0, 2.63, 0);
    }
    g = newPart('coupler', [e * 1.7, 2.6, 0]);
    add(g, new THREE.CylinderGeometry(.085, .085, .7, 20), std(0x6E7680, .8, .35), e * 11.72, .94, 0, [0, 0, Math.PI / 2]);        // drawbar out to the joint
    add(g, rbox(.34, .3, .36, .04), std(0x3B4048, .7, .4), e * 11.48, .94, 0);                                                    // guide casting
    add(g, new THREE.CylinderGeometry(.17, .17, .14, 28), std(0x59626C, .8, .35), e * 11.98, .94, 0, [0, 0, Math.PI / 2]);        // half of the clamp sleeve
    add(g, new THREE.CylinderGeometry(.2, .2, .03, 28), std(0x7C8793, .85, .3), e * 12.035, .94, 0, [0, 0, Math.PI / 2]);        // flange: the two flanges meet at the joint
    for (let k = 0; k < 8; k++) { const a = k * TAU / 8; add(g, new THREE.CylinderGeometry(.014, .014, .06, 6), std(0x20252B, .6, .5), e * 12.035, .94 + Math.cos(a) * .165, Math.sin(a) * .165, [0, 0, Math.PI / 2]); }
    g = newPart('coupler_draft', [e * 1.1, -1.2, 0]);
    add(g, rbox(.95, .34, .58, .04), std(0x4B535B, .7, .45), e * 10.95, .94, 0);
    [10.46, 11.44].forEach(x => add(g, new THREE.BoxGeometry(.05, .42, .66), std(0x39414A, .7, .45), e * x, .94, 0));
    add(g, new THREE.BoxGeometry(.8, .06, .9), M.steel, e * 10.95, .74, 0); [[-.35, -.4], [-.35, .4], [.35, -.4], [.35, .4]].forEach(([dx, dz]) => add(g, new THREE.CylinderGeometry(.03, .03, .05, 8), std(0x20252B, .6, .5), e * (10.95 + dx), .7, dz));
    g = newPart('coupler_hoses', [e * 1.3, -.4, 0]);
    [[-.55, 0xC4302B], [.55, 0xE9ECEF]].forEach(([z, col]) => { add(g, new THREE.TubeGeometry(new THREE.CatmullRomCurve3([new V3(e * 11.45, 1.22, z), new V3(e * 11.78, 1.06, z * 1.05), new V3(e * 11.96, .86, z)]), 14, .025, 8, false), M.rubber, 0, 0, 0); add(g, new THREE.CylinderGeometry(.04, .04, .1, 10), std(col, .4, .5), e * 12.0, .84, z, [0, 0, Math.PI / 2]); });
    add(g, new THREE.TubeGeometry(new THREE.CatmullRomCurve3([new V3(e * 11.45, 1.12, .2), new V3(e * 11.7, .78, .24), new V3(e * 11.94, .66, .1), new V3(e * 11.5, .6, -.1)]), 18, .03, 8, false), M.rubber, 0, 0, 0);
  });
  const lA = newPart('led_board', [0, 3.6, .6]), lB = newPart('led_board', [0, 3.6, -.6]);
  [[lA, 1], [lB, -1]].forEach(([gr, s]) => {
    const px = isD ? -.98 : s > 0 ? .97 : -1.0;
    add(gr, new THREE.PlaneGeometry(1.4, .175), new THREE.MeshBasicMaterial({ map: ledS.tex }), px, 3.2, s * 1.632, [0, s > 0 ? 0 : Math.PI, 0], { noShadow: true });
    add(gr, new THREE.BoxGeometry(1.46, .22, .02), std(0x9AA3AD, .8, .3), px, 3.2, s * 1.625);
  });
  const lv1 = newPart('livery', [0, 3.4, 2.2]), lv2 = newPart('livery', [0, 3.4, -2.2]);
  [[lv1, 1], [lv2, -1]].forEach(([gr, s]) => [[zoneD, -7.3, 2.4, .24, 3.27], [logoD, isD ? 1.6 : 5.4, 2.0, .42, 1.82], [irD, -5.6, 1.9, .125, 1.67]].forEach(([d, x, w, h, y]) =>
    add(gr, new THREE.PlaneGeometry(w, h), decalMat(d), x, y, s * 1.629, [0, s > 0 ? 0 : Math.PI, 0], { noShadow: true })));

  /* ── L2 cab nose (DTC): short blunt FRP nose, wide wrap-around windscreen, blue cheek swoosh (after the photographs) ── */
  if (isD) {
    const front = nsec(1), fz = t => 0.84 - 0.04 * Math.min(1, Math.max(0, (t - .36) / .24));
    g = newPart('nose', [0, 3.4, 0]);
    add(g, loft(nP, 48, 120, 0, 1, -Math.PI / 2, Math.PI * 1.5), NM.white);
    add(g, noseCap(1, 48), NM.white);
    SIDES.forEach(sg => add(g, loft((t, p) => nSide(t, -1 + (fBL(t) + 1) * p, sg), 70, 60, 0, 1, 0, 1, 1.009), NM.blue));
    add(g, loft((t, p) => nTop(t, (p * 2 - 1) * .003 + 0), 12, 2, .62, 1, 0, 1, 1.012), NM.dark);                      // split line between the two nose-cone pieces
    add(g, new THREE.BoxGeometry(.012, front.hh * 2 * .98, .008), dk(0x2A3038, .3, .6), front.x + .004, front.yc, 0);
    [-.58, .58].forEach(zr => {                                                                                      // shoulder panel joints, as in the line drawing
      add(g, loft((t, p) => nTop(t, zr + (p - .5) * .01), 40, 2, .63, 1, 0, 1, 1.010), NM.dark);
      add(g, new THREE.BoxGeometry(.01, front.hh * 2 * .9, .007), dk(0x2A3038, .3, .6), front.x + .003, front.yc, zr * front.hw);
    });
    g = newPart('windscreen', [0, 4.6, 0]);
    add(g, loft((t, p) => nTop(t, (p * 2 - 1) * (fz(t) + .07)), 24, 30, .22, .63, 0, 1, 1.004), NM.dark);                // black surround, including the LED-board band above the glass
    add(g, loft((t, p) => nTop(t, (p * 2 - 1) * fz(t)), 24, 30, .36, .60, 0, 1, 1.008), M.screen);
    const wlo = t => .14 + .36 * Math.pow(Math.min(1, t / .34), 1.6), whi = t => .74 - .14 * Math.pow(Math.min(1, t / .34), 2);       // angular side window: tall at the door, narrowing forward
    SIDES.forEach(sg => { add(g, loft((t, p) => nSide(t, wlo(t) - .05 + (whi(t) - wlo(t) + .1) * p, sg), 24, 10, .012, .345, 0, 1, 1.012), NM.dark); add(g, loft((t, p) => nSide(t, wlo(t) + (whi(t) - wlo(t)) * p, sg), 24, 10, .03, .33, 0, 1, 1.016), M.screen); });
    const fw = (t, p) => nTop(t, (p * 2 - 1) * fz(t));
    const gFl = newPart('flasher', [0, 1.2, 0]);                                                                                       // amber top lamp in the roof dome
    const fl = orient(add(gFl, new THREE.CircleGeometry(.11, 24), lampMat(0xFFB000, 0x4A3B16), 0, 0, 0, null, { noShadow: true }), (t, p) => nTop(t, (p * 2 - 1) * .8), .075, .5, .02, 0); fl.scale.x = 1.7;
    flashRefs.push(glowAt(gFl, fl.position.x, fl.position.y + .1, fl.position.z, 1.0, 0xFFB000, 0, .9, false, []));
    g = newPart('wipers', [0, 5.0, 0]);
    [-1, 1].forEach(sg => { orient(add(g, new THREE.BoxGeometry(.9, .022, .016), dk(0x15181C, .5, .5)), fw, .46, .5 + sg * .17, .03, .62 * sg); orient(add(g, new THREE.CylinderGeometry(.022, .022, .05, 8), dk(0x15181C, .5, .5), 0, 0, 0, [Math.PI / 2, 0, 0]), fw, .58, .5 + sg * .24, .03, 0); });
    g = newPart('headlight', [1.6, 3.0, 0]);
    SIDES.forEach(sg => {
      const f = (t, r) => nSide(t, r, sg);
      const hh = orient(add(g, new THREE.BoxGeometry(.5, .17, .05), dk(0x12161B, .4, .5)), f, .82, -.10, .012, sg * .75);
      orient(add(g, new THREE.CircleGeometry(.1, 24), dk(0x05070A, .5, .4), 0, 0, 0, null, { noShadow: true }), f, .82, -.10, .03, sg * .75).translateX(-.15);
      orient(add(g, new THREE.CircleGeometry(.078, 24), M.led, 0, 0, 0, null, { noShadow: true }), f, .82, -.10, .045, sg * .75).translateX(-.15);
      orient(add(g, new THREE.CircleGeometry(.05, 20), M.led, 0, 0, 0, null, { noShadow: true }), f, .82, -.10, .045, sg * .75).translateX(.15);
      const hp = hh.position.clone(), sl = new THREE.SpotLight(0xFFF1D6, 0, 85, .36, .6, 1.2), tg = new THREE.Object3D();
      sl.position.set(hp.x + .1, hp.y, hp.z); tg.position.set(hp.x + 30, -.1, hp.z * .55); g.add(sl); g.add(tg); sl.target = tg; lights.push({ l: sl, base: 6, day: .15, head: true });
      headBeam(g, hp, sg); glowAt(g, hp.x + .14, hp.y, hp.z, 1.15, 0xFFF3D0, .1, .95, true);
    });
    g = newPart('marker_lamps', [1.0, 3.2, 0]);                                         // white at the leading end, red at the trailing end
    [-.72, .72].forEach(zr => {
      const mk = new THREE.MeshBasicMaterial({ color: C(0xFFFFFF) }); markerRefs.mats.push(mk); const surf = (t, p) => nTop(t, p);
      orient(add(g, new THREE.CircleGeometry(.075, 18), dk(0x0E1114, .4, .5), 0, 0, 0, null, { noShadow: true }), surf, .28, zr, .012, 0);
      const lm = orient(add(g, new THREE.CircleGeometry(.05, 18), mk, 0, 0, 0, null, { noShadow: true }), surf, .28, zr, .02, 0);
      markerRefs.glows.push(glowAt(g, lm.position.x + .07, lm.position.y, lm.position.z, .5, 0xFFFFFF, 0, .8));
    });
    const nlg = mkDecal(560, 120, (c, w, h) => { c.textBaseline = 'middle'; c.fillStyle = '#FFFFFF'; c.font = `700 ${h * .55}px ${HI}`; c.fillText('वन्दे भारत', 10, h * .4); const tw = c.measureText('वन्दे भारत').width; c.lineWidth = h * .06; c.lineCap = 'round'; c.strokeStyle = '#FFFFFF'; c.beginPath(); c.moveTo(8, h * .8); c.quadraticCurveTo(tw * .6, h * 1.02, tw + 10, h * .5); c.stroke(); c.font = `700 ${h * .2}px Inter, Arial, sans-serif`; try { c.letterSpacing = (h * .05) + 'px'; } catch (e) { } c.fillText('EXPRESS', tw * .38, h * .86); });
    SIDES.forEach(sg => orient(add(parts.find(q => q.id === 'nose').g, new THREE.PlaneGeometry(1.3, .28), decalMat(nlg), 0, 0, 0, null, { noShadow: true }), (t, r) => nSide(t, r, sg), .3, -.38, .016, -Math.PI / 2));
    g = newPart('cab_door', [0, 3.4, 1.4]); const cdB = newPart('cab_door', [0, 3.4, -1.4]);
    [[g, 1], [cdB, -1]].forEach(([gr, s]) => {
      add(gr, new THREE.BoxGeometry(1.0, 2.04, .04), std(0x1C2530, .6, .5), 7.3, 2.34, s * 1.6);
      add(gr, new THREE.BoxGeometry(.94, 1.98, .05), M.door, 7.3, 2.34, s * 1.625);
      add(gr, new THREE.BoxGeometry(.5, .5, .055), M.glass, 7.15, 2.95, s * 1.63, null, { noShadow: true });
      add(gr, new THREE.BoxGeometry(.04, .2, .06), M.steel, 7.72, 2.3, s * 1.64); add(gr, new THREE.CylinderGeometry(.018, .018, 1.1, 8), M.steel, 7.9, 1.95, s * 1.68);
      add(gr, new THREE.BoxGeometry(.8, .05, .22), std(0x6C757F, .7, .45), 7.3, 1.3, s * 1.7);
      add(gr, new THREE.CylinderGeometry(.016, .016, 1.1, 8), M.steel, 6.85, 2.0, s * 1.68);
      [.98, 1.14].forEach(y => add(gr, new THREE.BoxGeometry(.5, .025, .18), M.steel, 7.3, y, s * 1.73));
    });
    g = newPart('front_coupler', [2.6, -0.9, 0]);                                    // sits inside the nose cone
    add(g, new THREE.CylinderGeometry(.09, .09, 1.4, 18), std(0x6E7680, .8, .35), TIP - 1.2, .96, 0, [0, 0, Math.PI / 2]);
    add(g, rbox(.5, .36, .46, .05), dk(0x3B4048, .7, .4), TIP - .48, .96, 0);                                                         // coupler head body
    add(g, new THREE.CylinderGeometry(.075, .17, .3, 22), dk(0x2A3038, .7, .4), TIP - .22, .96, 0, [0, 0, -Math.PI / 2]);              // centring cone, tip forward
    [[.12, 0xC4302B], [-.12, 0xE9C84A]].forEach(([dy, col]) => add(g, new THREE.CylinderGeometry(.028, .028, .08, 10), std(col, .4, .5), TIP - .3, .96 + dy, .2, [0, 0, Math.PI / 2]));
    add(g, new THREE.BoxGeometry(.12, .1, .2), dk(0x20252B, .5, .5), TIP - .32, .78, 0);                                              // electrical contact head
    add(g, new THREE.CircleGeometry(.23, 30), NM.dark, TIP + .003, .96, 0, [0, Math.PI / 2, 0], { noShadow: true });                 // opening in the nose
    add(g, new THREE.CircleGeometry(.15, 30), dk(0x59626C, .7, .4), TIP + .006, .96, 0, [0, Math.PI / 2, 0], { noShadow: true });
    add(g, new THREE.CircleGeometry(.055, 20), dk(0x15181C, .5, .5), TIP + .008, .96, 0, [0, Math.PI / 2, 0], { noShadow: true });
    g = newPart('deflector', [1.4, -1.4, 0]);                                         // white cattle-guard apron with blue cheeks, as in the photographs
    add(g, new THREE.BoxGeometry(1.4, .2, 1.8), NM.white, TIP - .25, .43, 0, [0, 0, -.2]);
    SIDES.forEach(s => add(g, new THREE.BoxGeometry(1.4, .26, .08), NM.blue, TIP - .3, .5, s * .88, [0, s * .12, -.2]));
    g = newPart('horn', [0, 6.0, 0]);
    [-.14, .14].forEach(z => add(g, new THREE.CylinderGeometry(.08, .03, .4, 14), std(0xB9BEC4, .8, .35), 8.4, 4.1, z, [0, 0, Math.PI / 2 - .2]));
    const lF = newPart('led_board', [1.0, 4.0, 0]);
    orient(add(lF, new THREE.PlaneGeometry(1.7, .2), new THREE.MeshBasicMaterial({ map: ledD.tex }), 0, 0, 0, null, { noShadow: true }), (t, p) => nTop(t, (1 - p * 2) * .8), .28, .5, .012, 0);
    const rd = mkDecal(128, 128, (c, w, h) => { c.fillStyle = '#E8590C'; c.beginPath(); c.arc(w / 2, h / 2, w * .48, 0, TAU); c.fill(); c.fillStyle = '#FFC21A'; c.beginPath(); c.arc(w / 2, h / 2, w * .34, 0, TAU); c.fill(); c.strokeStyle = '#1B2A4A'; c.lineWidth = 5; c.beginPath(); c.arc(w / 2, h / 2, w * .2, 0, TAU); c.stroke(); for (let k = 0; k < 8; k++) { c.beginPath(); c.moveTo(w / 2, h / 2); c.lineTo(w / 2 + Math.cos(k * Math.PI / 4) * w * .2, h / 2 + Math.sin(k * Math.PI / 4) * w * .2); c.stroke(); } });
    orient(add(g = parts.find(p => p.id === 'nose').g, new THREE.CircleGeometry(.14, 28), decalMat(rd), 0, 0, 0, null, { noShadow: true }), (t, p) => nTop(t, (p * 2 - 1) * .8), .70, .5, .016, 0);
  }

  /* ── L3 interior ── */
  const fx1 = isD ? 6.8 : 11.4;
  g = newPart('floor', [0, -0.45, 0]);
  add(g, new THREE.BoxGeometry(fx1 + 11.4, .06, 3.1), std(0x9AA1A9, .2, .8), (fx1 - 11.4) / 2, 1.30, 0);
  add(g, new THREE.BoxGeometry(isD ? 14.6 : 17.0, .008, .62), std(0x2B2F36, 0, 1), isD ? -1.4 : 0, 1.337, -.1, null, { noShadow: true });
  if (isD) add(g, new THREE.BoxGeometry(TIP - .5 - 6.8, .06, 1.9), std(0x59626C, .3, .7), (TIP - .5 + 6.8) / 2, 1.30, 0);
  const seatCC = newPart('seats', [0, 0, 0]); seatParts.cc = parts[parts.length - 1];
  const mkSeats = (gr, list, geoC, geoB, geoH, cc, cb, ch) => {
    const n = list.length, ic = add(gr, geoC, std(cc, .05, .85), 0, 0, 0, null, { instances: n }), ib = add(gr, geoB, std(cb, .05, .85), 0, 0, 0, null, { instances: n }), ih = add(gr, geoH, std(ch, .05, .8), 0, 0, 0, null, { instances: n }), ip = add(gr, new THREE.BoxGeometry(.1, .34, .1), std(0x5B636C, .7, .5), 0, 0, 0, null, { instances: n });
    const m = new THREE.Matrix4(), q = new THREE.Quaternion(), sc = new V3(1, 1, 1), tq = [-1, 1].map(f => new THREE.Quaternion().setFromEuler(new THREE.Euler(0, 0, f * .12))), F = p => p[2] || 1, T = p => tq[F(p) > 0 ? 1 : 0];   // p[2]: the way the seat faces along x
    list.forEach((p, i) => { ic.setMatrixAt(i, m.compose(new V3(p[0], 1.80, p[1]), q.identity(), sc)); ib.setMatrixAt(i, m.compose(new V3(p[0] - F(p) * .22, 2.14, p[1]), T(p), sc)); ih.setMatrixAt(i, m.compose(new V3(p[0] - F(p) * .27, 2.52, p[1]), T(p), sc)); ip.setMatrixAt(i, m.compose(new V3(p[0] - F(p) * .05, 1.57, p[1]), q.identity(), sc)); });
    [ic, ib, ih, ip].forEach(x => { x.instanceMatrix.needsUpdate = true; });
    const ia = add(gr, new THREE.BoxGeometry(.36, .045, .05), std(0x3A4048, .6, .5), 0, 0, 0, null, { instances: n });          // one armrest per seat, shared with its neighbour
    list.forEach((p, i) => ia.setMatrixAt(i, m.compose(new V3(p[0] - F(p) * .02, 1.97, p[1] + .225), q.identity(), sc))); ia.instanceMatrix.needsUpdate = true;
  };
  // NIDAAN: rows as on ICF's layouts. Both halves face a table in the middle; the end rows are a seat short.
  const ccList = [], Z3 = [1.24, .79, .34], Z2 = [-.62, -1.07], row = (x, f, n3) => { Z3.slice(0, n3).concat(Z2).forEach(z => ccList.push([x, z, f])); };
  if (isD) { [-6.65, -5.68, -4.71, -3.74, -2.78].forEach((x, i) => row(x, 1, [0, 1, 3, 3, 3][i])); [-1.15, -.2, .77, 1.75, 2.72].forEach((x, i) => row(x, -1, i === 4 ? 2 : 3)); }
  else for (let i = 0; i < 8; i++) { row(-6.92 + i * .94, 1, i ? 3 : 2); row(1.08 + i * .94, -1, i === 7 ? 2 : 3); }
  const tbx = isD ? -1.96 : .38; [[.79, 1.4], [-.85, 1.0]].forEach(([z, w]) => { add(seatCC, new THREE.BoxGeometry(.6, .03, w), std(0xCFC7B8, .1, .6), tbx, 2.02, z); add(seatCC, new THREE.BoxGeometry(.06, .68, .3), std(0x5B636C, .7, .5), tbx, 1.67, z); });
  if (isD) add(seatCC, new THREE.PlaneGeometry(1.2, 1.0), new THREE.MeshBasicMaterial({ map: tex(256, 214, (c, w, h) => { c.fillStyle = '#1C4FA0'; c.fillRect(0, 0, w, h); c.strokeStyle = '#fff'; c.lineWidth = 12; c.strokeRect(10, 10, w - 20, h - 20); c.beginPath(); c.arc(118, 138, 38, .2, 4.4); c.stroke(); c.beginPath(); c.moveTo(118, 62); c.lineTo(122, 122); c.lineTo(162, 122); c.lineTo(182, 166); c.stroke(); c.fillStyle = '#fff'; c.beginPath(); c.arc(116, 46, 13, 0, TAU); c.fill(); }) }), -7.05, 1.345, .95, [-Math.PI / 2, 0, 0], { noShadow: true });   // wheelchair space
  mkSeats(seatCC, ccList, rbox(.5, .12, .44, .05), rbox(.1, .62, .44, .05), rbox(.13, .2, .36, .06), 0xB69A6C, 0xB69A6C, 0xA23A6B);
  if (!isD) {
    const seatEC = newPart('seats', [0, 0, 0]); seatParts.ec = parts[parts.length - 1];
    const ecList = []; for (let i = 0; i < 13; i++) { const x = -6.85 + i * 1.18;[-1.1, -.55, .55, 1.1].forEach(z => ecList.push([x, z])); }
    mkSeats(seatEC, ecList, rbox(.54, .13, .5, .06), rbox(.11, .66, .5, .06), rbox(.14, .22, .4, .07), 0x6E2A3A, 0x6E2A3A, 0xB9A27A);
    seatParts.ec.hide = true;
  }
  const rl = AT.wall[1] - AT.wall[0] - .12, rc = (AT.wall[0] + AT.wall[1]) / 2;
  g = newPart('racks', [0, 0.25, 0]);
  SIDES.forEach(s => {
    add(g, new THREE.BoxGeometry(rl, .025, .5), M.glassClear, rc, 2.86, s * 1.17, null, { noShadow: true });
    add(g, new THREE.BoxGeometry(rl, .07, .03), M.steel, rc, 2.89, s * 0.92);
    add(g, new THREE.BoxGeometry(rl, .012, .035), M.led, rc, 2.93, s * 1.40, null, { noShadow: true });
    add(g, new THREE.BoxGeometry(rl, .22, .02), std(0xD7DBE0, .3, .6), rc, 2.98, s * 1.42);
  });
  const cl = isD ? 18.1 : 22.7, cx = isD ? -2.3 : 0;
  g = newPart('ceiling', [0, 0.7, 0]);
  add(g, new THREE.BoxGeometry(cl, .03, 3.0), std(0xECEEF0, .1, .7), cx, 3.40, 0);
  add(g, new THREE.BoxGeometry(cl, .02, .24), std(0xB8BEC5, .6, .4), cx, 3.385, 0);
  [-.5, .5].forEach(z => add(g, new THREE.BoxGeometry(cl, .012, .05), M.led, cx, 3.382, z, null, { noShadow: true }));
  add(g, new THREE.BoxGeometry(isT ? 18.4 : cl, .15, .6), std(0xB4BBC2, .7, .4), isT ? 2.1 : cx, 3.47, 0);
  g = newPart('safety_roof', [0, 0.7, 0]);
  [-5, 0, 5].forEach(x => [-.85, .85].forEach(z => {
    if (isD && x + 2.1 > 5.5) return;
    add(g, new THREE.SphereGeometry(.07, 14, 8, 0, TAU, 0, Math.PI / 2), std(0x15181C, .3, .4), x, 3.37, z, [Math.PI, 0, 0]);
    add(g, new THREE.CylinderGeometry(.05, .05, .02, 14), std(0xFFFFFF, 0, .5), x + 1.3, 3.38, z);
    add(g, new THREE.BoxGeometry(.18, .015, .1), std(0x2B2F36, .3, .6), x + 2.1, 3.38, z);
  }));
  g = newPart('cctv', [0, 0.9, 0]);
  (isD ? [-7.2, 2.9] : [-7.2, 7.7]).forEach(x => { add(g, new THREE.SphereGeometry(.09, 14, 10, 0, TAU, 0, Math.PI / 2), dk(0x15181C, .3, .3), x, 3.385, .0, [Math.PI, 0, 0]); add(g, new THREE.CylinderGeometry(.11, .11, .02, 16), dk(0xB8BEC5, .6, .4), x, 3.395, 0); });
  g = newPart('fire_detect', [0, 0.9, 0]);
  (isD ? [-4, 2.4, 5.4] : [-4, 4]).forEach(x => { add(g, new THREE.CylinderGeometry(.075, .075, .035, 18), std(0xF2F4F6, .1, .5), x, 3.385, -.55); add(g, new THREE.CylinderGeometry(.03, .03, .012, 12), M.led, x, 3.37, -.55, null, { noShadow: true }); });
  g = newPart('extinguisher', [0, 0.9, 0]);
  const zx = isD ? 1.4 : .62, zb = isD ? 1.5 : .7; (isD ? [-9.7, -9.93] : [-7.9, -8.13]).forEach(x => { add(g, new THREE.CylinderGeometry(.09, .09, .5, 14), dk(0xC4302B, .3, .5), x, 1.7, zx); add(g, new THREE.CylinderGeometry(.045, .045, .08, 10), dk(0x15181C, .3, .5), x, 1.98, zx); [1.52, 1.86].forEach(y => add(g, new THREE.BoxGeometry(.2, .03, .08), M.steel, x, y, zb)); add(g, new THREE.CylinderGeometry(.03, .03, .012, 12), dk(0xE9ECEF, .2, .5), x, 1.78, zx - .09, [Math.PI / 2, 0, 0]); });   // NIDAAN: both by the electrical panel (DTC: by the rear door)
  const hexTex = tex(256, 256, (c, w, h) => {
    c.fillStyle = '#E7E9EC'; c.fillRect(0, 0, w, h); c.strokeStyle = '#A9AEB6'; c.fillStyle = '#C7CBD1'; c.lineWidth = 2;
    for (let r = -1; r < 8; r++) for (let q = -1; q < 8; q++) { const cx0 = q * 44 + (r % 2) * 22, cy = r * 38; c.beginPath(); for (let k = 0; k < 6; k++) { const a = k * Math.PI / 3 + Math.PI / 6; c.lineTo(cx0 + 21 * Math.cos(a), cy + 21 * Math.sin(a)); } c.closePath(); if ((q + r) % 3 === 0) c.fill(); c.stroke(); }
  }, [1, 1.5]);
  const pX = AT.wall;
  g = newPart('partition', [0, 0.2, 0]);
  pX.forEach(x => {
    SIDES.forEach(s => add(g, new THREE.BoxGeometry(.06, 2.0, 1.0), new THREE.MeshStandardMaterial({ map: hexTex, roughness: .6 }), x, 2.34, s * 1.05));
    add(g, new THREE.BoxGeometry(.04, 1.9, 1.04), M.glassClear, x, 2.3, 0, null, { noShadow: true });
    add(g, new THREE.BoxGeometry(.06, .08, 1.12), M.steel, x, 1.37, 0); add(g, new THREE.BoxGeometry(.06, .08, 1.12), M.steel, x, 3.32, 0);
    add(g, new THREE.BoxGeometry(.05, .05, .05), std(0xFF4B3A, 0, .5), x - Math.sign(x) * .05, 2.6, .58);
  });
  g = newPart('pis', [0, 0.2, 0]);
  pX.forEach(x => {
    add(g, new THREE.BoxGeometry(.03, .22, .7), new THREE.MeshBasicMaterial({ color: C(0x0F1C2C) }), x - Math.sign(x) * .05, 3.2, 0);
    add(g, new THREE.PlaneGeometry(.62, .12), new THREE.MeshBasicMaterial({ map: ledD.tex }), x - Math.sign(x) * .07, 3.2, 0, [0, -Math.sign(x) * Math.PI / 2, 0]);
    SIDES.forEach(s => add(g, new THREE.BoxGeometry(.03, .34, .6), new THREE.MeshBasicMaterial({ color: C(0x16263B) }), x - Math.sign(x) * .05, 2.55, s * 1.05));
  });
  /* NIDAAN: the ends of the coach. The plug doors are at the very ends; pantry, electrical panel and toilets stand between door and saloon */
  const cab = (x0, x1, z0, z1, m) => add(g, new THREE.BoxGeometry(x1 - x0, 2.0, Math.abs(z1 - z0)), m, (x0 + x1) / 2, 2.34, (z0 + z1) / 2);
  const face = (x0, x1, y0, y1, z, s, m, t = .02) => add(g, new THREE.BoxGeometry(x1 - x0, y1 - y0, t), m, (x0 + x1) / 2, (y0 + y1) / 2, z + s * t / 2, null, { noShadow: true });   // a panel on a cabinet side; s: which way it looks
  const WH = std(0xC4CAD1, .6, .4), GR = std(0x59626C, .5, .55), DK = std(0x2B2F36, .4, .6), tip = (x, z, along) => { add(g, new THREE.BoxGeometry(along ? .38 : .07, .4, along ? .07 : .38), std(0x3C4A63, .1, .8), x, 2.05, z, null, { noShadow: true }); add(g, new THREE.BoxGeometry(along ? .38 : .1, .34, along ? .1 : .38), std(0x33405A, .1, .8), x, 1.75, z, null, { noShadow: true }); };
  g = newPart('pantry', [0, 0.2, 0]);
  if (isD) {
    cab(4.62, 5.9, .47, 1.5, WH); face(4.75, 5.75, 2.3, 2.95, .47, -1, DK); face(4.75, 5.75, 2.24, 2.28, .47, -1, M.steel, .05); [4.95, 5.55].forEach(x => face(x - .27, x + .27, 1.42, 2.15, .47, -1, std(0xDDE1E5, .5, .4)));
    [5.62, 5.23, 4.84].forEach(x => tip(x, -1.46, true)); add(g, new THREE.BoxGeometry(.04, 2.0, .75), WH, 4.6, 2.34, -1.14);      // three tip-up crew seats and a screen by the door
    [-8.95, -9.36].forEach(x => tip(x, 1.48, true));                                                                                  // two more opposite the toilet
  } else {
    cab(-10.02, -7.76, -.5, -1.54, WH); face(-9.9, -8.7, 2.3, 2.95, -.5, 1, DK); face(-9.9, -8.7, 2.24, 2.28, -.5, 1, M.steel, .05); [-9.6, -9.0, -8.35].forEach(x => face(x - .28, x + .28, 1.42, 2.15, -.5, 1, std(0xDDE1E5, .5, .4))); face(-8.63, -8.07, 2.24, 3.2, -.5, 1, std(0xDDE1E5, .5, .4));
    cab(-8.4, -7.76, .74, 1.54, WH); [-.72, -1.16].forEach(z => tip(-10.06, z, false));                                              // more pantry storage beside the panel; two tip-up seats
  }
  bake(g);
  const panel = (x0, x1, z, s) => { const n = Math.round((x1 - x0) / .5), w = (x1 - x0) / n; for (let i = 0; i < n; i++) { const a = x0 + i * w; face(a + .015, a + w - .015, 1.4, 3.28, z, s, std(0x6A737E, .5, .5)); for (let k = 0; k < 5; k++) face(a + .1, a + w - .1, 1.5 + k * .05, 1.52 + k * .05, z + s * .02, s, DK, .01); face(a + w - .09, a + w - .06, 2.2, 2.4, z + s * .02, s, M.steel, .03); } };
  g = newPart('ecc', [0, 0.2, 0]);
  if (isD) {
    cab(5.92, 6.76, -.47, -1.52, GR); cab(5.92, 6.76, .47, 1.52, GR); panel(5.92, 6.76, -.47, 1); panel(5.92, 6.76, .47, -1);        // behind the cab wall: CRW cabinet, and the train-protection cabinet
    cab(-8.48, -7.88, 1.36, 1.54, GR); face(-8.44, -7.92, 1.5, 3.1, 1.36, -1, std(0x6A737E, .5, .5));                               // AC (RMPU) control panel by the rear partition
  } else { cab(-10.02, -8.42, .7, 1.54, GR); panel(-10.02, -8.42, .7, -1); }
  bake(g);
  g = newPart('lavatory', [0, 0.2, 0]); const FRP = std(0xE6E9EC, .1, .65), LEAF = std(0xB9C4CF, .2, .6), GRN = new THREE.MeshBasicMaterial({ color: C(0x2ECC71) });
  if (isD) {                                                       // one large toilet for wheelchair users, rounded towards the door
    const o = new THREE.Shape(); o.moveTo(-7.9, -1.52); o.lineTo(-7.9, -.1); o.lineTo(-9.0, -.02); o.absarc(-9.12, -.92, .9, Math.PI / 2, Math.PI, false); o.lineTo(-10.02, -1.52);
    add(g, new THREE.ExtrudeGeometry(o, { depth: 1.98, bevelEnabled: false, curveSegments: 18 }), FRP, 0, 3.33, 0, [Math.PI / 2, 0, 0]);
    add(g, new THREE.CylinderGeometry(.915, .915, 1.8, 18, 1, true, Math.PI * 1.55, Math.PI * .4), LEAF, -9.12, 2.27, -.92);
    add(g, new THREE.BoxGeometry(.14, .06, .03), GRN, -9.0, 3.26, -.005);
  } else SIDES.forEach(s => {
    cab(8.32, 10.02, s * .55, s * 1.54, FRP); face(9.2, 9.86, 1.38, 3.12, s * .55, -s, LEAF); face(9.24, 9.28, 2.1, 2.35, s * .53, -s, M.steel);
    face(9.46, 9.6, 3.19, 3.25, s * .55, -s, GRN);
  });
  bake(g);
  g = newPart('blinds', [0, 0.35, 0]); const gB2 = newPart('blinds', [0, 0.35, 0]);
  [[g, 1], [gB2, -1]].forEach(([gr, s]) => { const bm = std(0xE9DFC9, .0, .9); for (let i = 0; i < nb; i++) { const h = .22 + ((i * 7 + (s > 0 ? 0 : 3)) % 5) * .1; add(gr, new THREE.BoxGeometry(1.42, h, .014), bm, -6.86 + i * 1.96, 2.93 - h / 2, s * 1.57, null, { noShadow: true }); add(gr, new THREE.BoxGeometry(1.42, .018, .03), M.steel, -6.86 + i * 1.96, 2.93 - h, s * 1.565); } });
  if (isD) {
    g = newPart('cab_desk', [1.4, 0.3, 0]);
    const bk = dk(0x39414A, .3, .6), screen = tex(256, 160, (c, w, h) => { c.fillStyle = '#06101C'; c.fillRect(0, 0, w, h); c.fillStyle = '#143A6B'; c.fillRect(8, 8, w - 16, 28); c.fillStyle = '#7FD0FF'; c.font = '700 20px Arial'; c.fillText('TCMS  130 km/h', 16, 29); c.strokeStyle = '#7FD0FF'; c.lineWidth = 5; c.beginPath(); c.arc(w * .3, h * .66, 34, Math.PI * .85, Math.PI * 2.15); c.stroke(); c.strokeStyle = '#FFB000'; c.beginPath(); c.moveTo(w * .3, h * .66); c.lineTo(w * .3 + 22, h * .66 - 20); c.stroke(); for (let i = 0; i < 6; i++) { c.fillStyle = i % 4 === 2 ? '#FFB000' : '#2ECC71'; c.fillRect(w * .58 + (i % 3) * 36, 56 + Math.floor(i / 3) * 34, 28, 22); } });
    [6.8].forEach(x => { [[-1.0, 1.05], [1.0, 1.05]].forEach(([z, w]) => add(g, new THREE.BoxGeometry(.08, 2.1, w), std(0xD9DDE2, .1, .7), x, 2.37, z * 1.0 - 0.0 + (z > 0 ? 0.0 : 0.0))); add(g, new THREE.BoxGeometry(.04, 1.9, .86), M.glassClear, x, 2.3, 0, null, { noShadow: true }); });
    // NIDAAN: the panels on the cab's rear wall (depot, 24 Dec 2026): CRW and the MCBs behind the LP on the left, TCAS behind the ALP
    const wall = (z, w, y, h, draw) => { add(g, rbox(.05, h + .06, w + .05, .015), std(0x8E959C, .5, .5), 6.865, y, z); add(g, new THREE.PlaneGeometry(w, h), new THREE.MeshBasicMaterial({ map: tex(512, Math.round(512 * h / w), draw) }), 6.912, y, z, [0, Math.PI / 2, 0], { noShadow: true }); };
    const head = (c, w, t) => { c.fillStyle = '#1D2A3A'; c.fillRect(0, 0, w, 46); c.fillStyle = '#fff'; c.font = '700 32px Arial'; c.textAlign = 'center'; c.fillText(t, w / 2, 34); };
    wall(-.77, .5, 2.42, 1.1, (c, w, h) => {
      c.fillStyle = '#C9CDD0'; c.fillRect(0, 0, w, h); head(c, w, 'CRW'); const rh = (h - 56) / 7, row = { 0: 'BAL ISO  CAB SEL', 2: 'ADCR BYPASS', 4: 'START ALL MAC', 6: 'PB ISO' };
      for (let r = 0; r < 7; r++) for (let i = 0; i < 4; i++) { const x = w * (.125 + i * .25), y = 56 + rh * (r + .56), btn = r === 4 && i < 3; c.fillStyle = '#1B1E22'; c.beginPath(); c.arc(x, y, 34, 0, TAU); c.fill(); c.fillStyle = btn ? ['#F2C21A', '#2E9E57', '#2C62B8'][i] : '#3A4048'; c.beginPath(); c.arc(x, y, 24, 0, TAU); c.fill(); if (!btn) { c.fillStyle = '#E9ECEF'; c.fillRect(x - 4, y - 24, 8, 30); } }
      c.fillStyle = '#15181C'; c.font = '600 21px Arial'; for (const r in row) c.fillText(row[r], w / 2, 56 + rh * +r + 20);
    });
    wall(-1.27, .42, 2.42, 1.1, (c, w, h) => { c.fillStyle = '#D5D8DA'; c.fillRect(0, 0, w, h); head(c, w, 'MCB'); const rh = (h - 56) / 6; for (let r = 0; r < 6; r++) { c.fillStyle = '#9AA0A6'; c.fillRect(14, 56 + rh * r + 26, w - 28, rh - 44); for (let i = 0; i < 12; i++) { c.fillStyle = '#F4F5F6'; c.fillRect(20 + i * 40, 56 + rh * r + 32, 34, rh - 56); c.fillStyle = '#15181C'; c.fillRect(30 + i * 40, 56 + rh * r + rh * .42, 14, 26); } } });
    wall(1.0, .8, 2.42, 1.1, (c, w, h) => { c.fillStyle = '#B9BEC3'; c.fillRect(0, 0, w, h); head(c, w, 'TCAS'); c.strokeStyle = '#6C737A'; c.lineWidth = 5; c.strokeRect(16, 60, w - 32, h - 76); c.fillStyle = '#30363D'; c.fillRect(w - 60, h * .5, 16, 70); for (let i = 0; i < 6; i++) c.fillRect(60, h * .72 + i * 18, w * .45, 7); });
    add(g, rbox(1.1, .85, 2.0, .22), bk, 9.8, 1.75, 0);
    add(g, new THREE.BoxGeometry(.8, .05, 1.7), dk(0x20252B, .3, .6), 9.74, 2.2, 0, [0, 0, -.32]);
    [-.5, .5].forEach(z => { const sm = add(g, new THREE.PlaneGeometry(.5, .31), new THREE.MeshBasicMaterial({ map: screen }), 9.8, 2.3, z, [0, -Math.PI / 2, 0], { noShadow: true }); sm.rotateX(.32); sm.position.x = 9.78; });
    add(g, new THREE.CylinderGeometry(.04, .05, .2, 12), dk(0x15181C, .5, .5), 9.7, 2.3, -.8); add(g, new THREE.BoxGeometry(.06, .22, .05), dk(0xC4302B, .3, .5), 9.7, 2.48, -.8, [0, 0, .5]);
    add(g, rbox(.55, .1, .55, .06), dk(0x1F252C, .1, .9), 8.4, 1.78, 0); add(g, rbox(.1, .72, .52, .05), dk(0x1F252C, .1, .9), 8.15, 2.15, 0); add(g, new THREE.CylinderGeometry(.04, .04, .4, 10), M.steel, 8.4, 1.55, 0);
    g = newPart('cab_light', [0.8, 1.3, 0]);
    add(g, new THREE.CylinderGeometry(.13, .13, .03, 20), lampMat(0xFFF1D8, 0x8A8F94), 8.75, 3.72, 0, null, { noShadow: true });
    add(g, new THREE.BoxGeometry(.02, .03, 1.7), lampMat(0xBFDFFF, 0x4C5560), 9.24, 2.13, 0, null, { noShadow: true });
    glowAt(g, 8.75, 3.62, 0, .9, 0xFFE6BF, .05, .45);
    [[0xFFE6BF, 6, 1.5, 8.6, 3.2, .5], [0x9CC8FF, 3.4, .9, 9.0, 2.4, .3]].forEach(([col, dist, base, x, y, day]) => { const pl = new THREE.PointLight(col, 0, dist, 1.5); pl.position.set(x, y, 0); g.add(pl); lights.push({ l: pl, base, day }); });
  }

  /* ── lights, door gear and small fittings (all coaches) ── */
  const lampWhite = lampMat(0xFFFBEF, 0x8A8F94), lampGreen = lampMat(0x2ECC71, 0x1B3A2A), lampRed = lampMat(0xFF3B30, 0x3A1B18), lampCool = lampMat(0xDDEEFF, 0x6E747B);
  g = newPart('saloon_lights', [0, 0.9, 0]);
  for (let i = 0; i < nb; i++) SIDES.forEach(s => add(g, new THREE.BoxGeometry(.9, .012, .2), lampWhite, -6.86 + i * 1.96, 3.372, s * .78, null, { noShadow: true }));
  dX.forEach(x => add(g, new THREE.BoxGeometry(.6, .012, .5), lampWhite, x, 3.372, 0, null, { noShadow: true }));
  (isD ? [-8, -4, 0, 3.2] : [-8, -4, 0, 4, 8]).forEach(x => { const pl = new THREE.PointLight(0xFFEBD0, 0, 6.5, 1.4); pl.position.set(x, 3.1, 0); g.add(pl); lights.push({ l: pl, base: 1.1, day: .45 }); });
  const noticeT = tex(160, 256, (c, w, h) => { c.fillStyle = '#fff'; c.fillRect(0, 0, w, h); c.fillStyle = '#F2C21A'; c.fillRect(8, 8, w - 16, 40); c.fillStyle = '#15181C'; c.font = '700 24px Arial'; c.textAlign = 'center'; c.fillText('CAUTION !!', w / 2, 37); c.font = '700 21px Arial'; c.fillText('EMERGENCY', w / 2, 112); c.fillStyle = '#C92A22'; c.fillRect(30, 126, 100, 90); c.fillStyle = '#7E1520'; c.beginPath(); c.arc(80, 171, 32, 0, TAU); c.fill(); });
  const dlA = newPart('door_lamps', [0, 0.2, 1.4]), dlB = newPart('door_lamps', [0, 0.2, -1.4]), opA = newPart('door_operator', [0, 0.9, 0]), opB = newPart('door_operator', [0, 0.9, 0]);
  [[dlA, opA, 1], [dlB, opB, -1]].forEach(([gr, op, s]) => dX.forEach(x => {
    add(gr, new THREE.BoxGeometry(.22, .09, .03), dk(0x15181C, .3, .5), x, 3.2, s * 1.632);
    add(gr, new THREE.BoxGeometry(.07, .05, .012), lampGreen, x - .05, 3.2, s * 1.65, null, { noShadow: true }); add(gr, new THREE.BoxGeometry(.07, .05, .012), lampRed, x + .05, 3.2, s * 1.65, null, { noShadow: true });
    const pool = new THREE.Mesh(new THREE.PlaneGeometry(1.7, 1.5), new THREE.MeshBasicMaterial({ map: glowTex, color: C(0xFFE9B8), transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false, fog: false }));
    pool.rotation.x = -Math.PI / 2; pool.position.set(x, -.28, s * 1.95); pool.renderOrder = 4; gr.add(pool); glows.push({ m: pool.material, o: pool, d: 0, n: .7 });
    // NIDAAN: the gear above a plug door and on the pillar beside it, from the video of 24 Dec 2026. The cover is hinged along its lower edge.
    const zi = s * 1.5, open = x === dX[0] && s < 0, u = d => x + inn(x) * d, red = std(0xC92A22, .25, .45), pl = std(0xD3CEC6, .2, .6), px = u(.6), zp = s * 1.52, faceIn = s > 0 ? [0, Math.PI, 0] : null;
    add(op, new THREE.BoxGeometry(1.24, .02, .14), M.steel, x, 3.15, zi); add(op, new THREE.BoxGeometry(.12, .07, .05), dk(0x3A4048, .6, .5), u(-.2), 3.17, s * 1.45);
    add(op, new THREE.CylinderGeometry(.035, .035, .18, 16), red, u(-.42), 3.2, zi, [0, 0, Math.PI / 2]); [-.115, .115].forEach(d => add(op, new THREE.CylinderGeometry(.036, .036, .05, 16), d < 0 ? M.steel : dk(0x1B1E22, .3, .6), u(-.42) + d, 3.2, zi, [0, 0, Math.PI / 2]));
    add(op, new THREE.BoxGeometry(.6, .15, .02), std(0xC9CED2, .6, .4), u(.08), 3.25, zi); add(op, new THREE.BoxGeometry(.54, .03, .03), std(0xE9ECEF, .1, .5), u(.08), 3.3, zi - s * .02); for (let i = 0; i < 7; i++) add(op, new THREE.CylinderGeometry(.006, .006, .1, 6), dk(0x1B1E22, .1, .8), u(-.15 + i * .076), 3.24, zi - s * .022);
    add(op, new THREE.BoxGeometry(.22, .13, .05), dk(0x30363D, .5, .5), u(.49), 3.25, zi);                                                     // door control unit
    const cov = new THREE.Group(); cov.position.set(x, 3.13, s * 1.41); cov.rotation.x = open ? -s * 2.5 : 0; cov.userData.id = 'door_operator'; op.add(cov);
    add(cov, new THREE.BoxGeometry(1.26, .24, .015), pl, 0, .12, 0); add(cov, new THREE.SphereGeometry(.022, 12, 8), dk(0x15181C, .3, .3), -.3, .06, -s * .012); add(cov, new THREE.BoxGeometry(.09, .03, .012), std(0xF0932B, .1, .4), inn(x) * .5, .06, -s * .012);
    add(op, new THREE.BoxGeometry(.17, 1.9, .03), pl, px, 2.35, zp); const zs = zp - s * .02;                                                  // pillar: notice, speaker, key switch, emergency handle, notices
    add(op, new THREE.BoxGeometry(.1, .3, .006), std(0xA31F33, .1, .6), px, 2.86, zs); add(op, new THREE.CylinderGeometry(.04, .04, .01, 20), dk(0x20252B, .3, .8), px, 2.62, zs, [Math.PI / 2, 0, 0]); add(op, new THREE.CylinderGeometry(.018, .018, .02, 14), dk(0x15181C, .5, .4), px, 2.52, zs, [Math.PI / 2, 0, 0]);
    add(op, new THREE.BoxGeometry(.13, .13, .012), std(0xE4DFD8, .2, .4), px, 2.38, zs); add(op, new THREE.BoxGeometry(.09, .09, .014), std(0x7E1520, .2, .5), px, 2.38, zs - s * .002); add(op, new THREE.BoxGeometry(.075, .02, .02), red, px, 2.38, zs - s * .014, [0, 0, .5]);
    add(op, new THREE.PlaneGeometry(.1, .16), new THREE.MeshBasicMaterial({ map: noticeT }), px, 2.21, zs - s * .004, faceIn, { noShadow: true }); add(op, new THREE.BoxGeometry(.1, .26, .006), std(0xA31F33, .1, .6), px, 1.98, zs);
  }));
  g = newPart('handrails', [0, 0.2, 0]);
  dX.forEach(x => SIDES.forEach(s => [-.55, .55].forEach(d => add(g, new THREE.CylinderGeometry(.022, .022, 1.95, 10), M.steel, x + d, 2.3, s * 1.3))));
  g = newPart('pea_unit', [0, 0.2, 0]);
  // NIDAAN: on the walls that face each entrance: [x, z, which way it looks]
  (isD ? [[4.6, .75, -1], [4.57, -1.0, -1], [-7.87, .75, -1], [-10.04, -1.2, -1]] : [[-10.04, -.6, -1], [-10.04, .95, -1], [10.04, .75, 1], [10.04, -.75, 1]]).forEach(([x, z, f]) => { add(g, new THREE.BoxGeometry(.04, .2, .12), std(0xC4302B, .3, .5), x, 2.55, z); add(g, new THREE.BoxGeometry(.01, .03, .03), lampGreen, x + f * .023, 2.63, z, null, { noShadow: true }); add(g, new THREE.CylinderGeometry(.03, .03, .01, 12), dk(0x15181C, .4, .5), x + f * .023, 2.5, z, [0, 0, Math.PI / 2]); });
  g = newPart('charging_points', [0, 0.2, 0]);
  for (let i = 0; i < nb; i++) SIDES.forEach(s => { add(g, new THREE.BoxGeometry(.13, .09, .03), dk(0x20252B, .4, .5), -6.86 + i * 1.96 + .35, 1.66, s * 1.545); add(g, new THREE.BoxGeometry(.02, .02, .01), lampGreen, -6.86 + i * 1.96 + .35, 1.7, s * 1.562, null, { noShadow: true }); });
  g = newPart('emerg_light', [0, 0.3, 0]);
  dX.forEach(x => SIDES.forEach(s => { [-.42, .42].forEach(d => add(g, new THREE.BoxGeometry(.16, .07, .03), lampCool, x + d, 1.4, s * 1.55, null, { noShadow: true })); }));
  dX.forEach(x => add(g, new THREE.BoxGeometry(.3, .02, .1), lampCool, x, 3.37, .45, null, { noShadow: true }));

  /* ── L4 underframe + equipment ── */
  const uf1 = isD ? 7.5 : 11.4, ul = uf1 + 11.4, uc = (uf1 - 11.4) / 2;
  g = newPart('underframe', [0, -0.9, 0]);
  SIDES.forEach(s => add(g, new THREE.BoxGeometry(ul, .3, .12), std(0x6A737E, .6, .5), uc, 1.15, s * 1.38));
  add(g, new THREE.BoxGeometry(ul, .3, .3), std(0x59626C, .6, .5), uc, 1.15, 0);
  for (let x = -10.5; x <= uf1 - .9; x += 1.5) add(g, new THREE.BoxGeometry(.12, .2, 2.7), std(0x6A737E, .6, .5), x, 1.15, 0);
  [-7.45, 7.45].forEach(x => add(g, new THREE.BoxGeometry(.8, .3, 2.8), std(0x474F59, .6, .5), x, 1.12, 0));
  if (isD) { const nl = TIP - .4 - 8.0, nc = (TIP - .4 + 8.0) / 2; add(g, new THREE.BoxGeometry(nl, .26, 1.7), std(0x59626C, .6, .5), nc, 1.14, 0); SIDES.forEach(s => add(g, new THREE.BoxGeometry(nl, .26, .1), std(0x6A737E, .6, .5), nc, 1.14, s * .85)); }
  g = newPart('cover_sheet', [0, -1.3, 0]);
  add(g, new THREE.BoxGeometry(ul, .014, 3.0), std(0x8B939C, .85, .4), uc, .96, 0); if (isD) add(g, new THREE.BoxGeometry(TIP - .4 - 8.0, .014, 1.7), std(0x8B939C, .85, .4), (TIP - .4 + 8.0) / 2, .96, 0);
  g = newPart('cable_duct', [0, -1.0, 0]); SIDES.forEach(s => { add(g, new THREE.BoxGeometry(10.8, .05, .2), std(0x3E4650, .6, .5), 0, .9, s * 1.22); add(g, new THREE.BoxGeometry(10.8, .12, .015), std(0x3E4650, .6, .5), 0, .94, s * 1.31); });
  const eq = (id, vy) => newPart(id, [0, vy, 0]), V = -1.7, cyl = (gr, r, l, m, x, y, z, rot) => add(gr, new THREE.CylinderGeometry(r, r, l, r < .03 ? 6 : r < .1 ? 12 : 22), m, x, y, z, rot, { noShadow: r < .1 });
  // NIDAAN: the order and places below are measured from ICF's equipment layouts in the V2 manual, Vol II (pp. 28 DTC, 29 MC,
  // 30 TC, 32 NDTC) and checked against an 8-car Medha/Knorr-Bremse rake (depot visit, 24 Dec 2026). The faces seen from the
  // coach's left (-z) are the ones photographed; sizes across the coach are not on the drawings.
  const Z90 = [Math.PI / 2, 0, 0], X90 = [0, 0, Math.PI / 2], RED = std(0xC92A22, .25, .45), BOX = std(0x9AA0A2, .45, .55), BOX2 = std(0xB4B8B8, .4, .55), DKG = dk(0x2B2F36, .5, .55), PLATE = std(0xD8DCDE, .3, .5), BLK = dk(0x1B1E22, .3, .6), TANK = std(0x8F9698, .5, .5);
  const bx = (gr, w, h, d, m, x, y, z, rot) => add(gr, new THREE.BoxGeometry(w, h, d), m, x, y, z, rot, { noShadow: Math.max(w, h, d) < .6 }), rb = (gr, w, h, d, m, x, y, z, r = .03) => add(gr, rbox(w, h, d, r), m, x, y, z);
  const hose = (gr, pts, r, m) => add(gr, new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts.map(p => new V3(p[0], p[1], p[2]))), 10, r, 5, false), m || M.rubber, 0, 0, 0, null, { noShadow: true });
  const tagTex = {}, tag = (gr, text, x, y, z, s, w = .12, h = .04) => {   // small engraved label facing outwards on side s
    const k = text + w / h; tagTex[k] = tagTex[k] || new THREE.MeshBasicMaterial({ map: tex(256, Math.round(256 * h / w), (c, W, H) => { c.fillStyle = '#F1F3F4'; c.fillRect(0, 0, W, H); c.fillStyle = '#15181C'; c.font = '700 ' + Math.round(H * .72) + 'px Arial'; c.textAlign = 'center'; c.textBaseline = 'middle'; c.fillText(text, W / 2, H / 2, W * .92); }) });
    add(gr, new THREE.PlaneGeometry(w, h), tagTex[k], x, y, z + s * .004, s > 0 ? null : [0, Math.PI, 0], { noShadow: true });
  };
  const tankZ = (gr, x, r, l, y, m = TANK, z = 0) => { cyl(gr, r, l, m, x, y, z, Z90); SIDES.forEach(s => { const e = add(gr, new THREE.SphereGeometry(r, 20, 10), m, x, y, z + s * l / 2); e.scale.z = .3; }); [-.3, .3].forEach(k => { const b = add(gr, new THREE.TorusGeometry(r + .006, .012, 4, 22), DKG, x, y, z + k * l, null, { noShadow: true }); bx(gr, .1, .1, .06, DKG, x, .95, z + k * l); }); };
  const tankX = (gr, x, z, r, l, y) => { cyl(gr, r, l, TANK, x, y, z, X90); [-1, 1].forEach(s => { const e = add(gr, new THREE.SphereGeometry(r, 18, 10), TANK, x + s * l / 2, y, z); e.scale.x = .35; }); };
  const twin = (gr, x) => { tankX(gr, x, -.26, .19, .62, .72); tankX(gr, x, .26, .19, .62, .72); rb(gr, .14, .2, .13, BOX2, x, .8, 0, .02); [-1, 1].forEach(s => hose(gr, [[x, .8, s * .06], [x + .1, .84, s * .12], [x + .16, .8, s * .2]], .012, M.steel)); };
  const cock = (gr, x, y, z, s, o = {}) => {       // red butterfly handle with a steel hub; o.h = lying across, o.k = scale
    const k = o.k || 1; bx(gr, .1 * k, .11 * k, .05, BLK, x, y, z + s * .025);
    const w = add(gr, new THREE.SphereGeometry(.062 * k, 10, 6), RED, x, y, z + s * .062, null, { noShadow: true }); w.scale.set(o.h ? 1 : .34, o.h ? .34 : 1, .22); cyl(gr, .017 * k, .035, M.steel, x, y, z + s * .072, Z90);
  };
  const waterTank = x => {                         // 1,100 L: a cylinder across the coach, bolted covers, a strainer and hose nozzle on each side
    g = eq('water_tank', V); cyl(g, .37, 2.36, BOX2, x, .59, 0, Z90); [-.8, 0, .8].forEach(z => add(g, new THREE.TorusGeometry(.376, .014, 4, 24), DKG, x, .59, z, null, { noShadow: true }));
    SIDES.forEach(s => {
      cyl(g, .4, .035, BOX2, x, .59, s * 1.19, Z90); for (let i = 0; i < 16; i++) cyl(g, .013, .03, M.steel, x + Math.cos(i * TAU / 16) * .365, .59 + Math.sin(i * TAU / 16) * .365, s * 1.215, Z90);
      cyl(g, .04, .12, M.steel, x + .08, .72, s * 1.26, Z90); cyl(g, .035, .16, M.steel, x + .16, .7, s * 1.3, X90); cyl(g, .05, .05, std(0xD9DDE0, .7, .3), x + .26, .7, s * 1.3, X90); bx(g, .1, .1, .05, BOX2, x - .04, .9, s * 1.27);
      hose(g, [[x - .4, .5, s * 1.24], [x - .15, .4, s * 1.25], [x + .1, .26, s * 1.24]], .012, M.steel);
    });
    bx(g, .1, .06, 1.9, DKG, x - .3, .95, 0); bx(g, .1, .06, 1.9, DKG, x + .3, .95, 0);
  };
  const endPanel = (gr, x, zc = 0) => {            // end pneumatic panel: a cabinet with one door on each side
    rb(gr, .5, .52, 1.5, BOX, x, .66, zc); SIDES.forEach(s => { const z = zc + s * .75; bx(gr, .42, .42, .02, BOX2, x, .66, z + s * .008); [-.13, .13].forEach(y => cyl(gr, .018, .02, M.steel, x + .17, .66 + y, z + s * .025, Z90)); bx(gr, .16, .07, .008, PLATE, x - .06, .76, z + s * .02); hose(gr, [[x - .18, .42, z - s * .1], [x - .2, .34, z - s * .02], [x - .34, .36, z - s * .05]], .014, M.steel); });
  };
  /* The brake skid (middle pneumatic panel). Side s faces out; u runs left to right as a person standing there sees it. */
  const skid = (gr, xc, w, s, zf) => {
    const from = gr.children.length, k = w / 2.2, X = u => xc - s * -1 * u * k, D = (u, y, z, a, b, c, m) => bx(gr, a * k, b, c, m, X(u), y, zf + s * z), T2 = zf + s * .07;
    bx(gr, w, .07, .5, BOX, xc, .92, zf - s * .18); bx(gr, w, .09, .05, BOX, xc, .355, zf + s * .02); [-1.09, -.56, -.1, .27, .78, 1.09].forEach(u => D(u, .64, -.02, .035, .5, .08, BOX));
    for (let i = 0; i < 7; i++) { const o = add(gr, new THREE.CylinderGeometry(.022, .022, .012, 18), BLK, X(-.93 + i * .31), .357, zf + s * .046, Z90, { noShadow: true }); o.scale.x = 3.2; }
    for (let i = 0; i <= 8; i++) bx(gr, .006, .006, .42, M.steel, X(-1.08 + i * .27), .315, zf - s * .2); [0, .14, .28, .42].forEach(d => bx(gr, w, .006, .006, M.steel, xc, .315, zf - s * d));
    [-.825, .935].forEach((u, i) => {              // the two electronic control units, one at each end
      const uw = i ? .27 : .49; D(u, .64, -.02, uw, .46, .16, BLK); for (let n = 0; n < 4; n++) D(u, .5 + n * .095, .065, uw * .88, .075, .015, n % 2 ? BOX2 : DKG); D(u, .845, .07, uw * .5, .035, .01, PLATE);
    });
    const board = (u, uw, t) => { D(u, .645, 0, uw, .5, .04, BOX2); tag(gr, t, X(t === 'B01' ? .68 : u), .418, zf + s * .02, s, .11, .04); [-1, 1].forEach(q => { const p = cyl(gr, .012, .17, M.steel, X(u + q * uw * .38), .835, zf + s * .1, Z90); cyl(gr, .024, .012, M.steel, X(u + q * uw * .38), .835, zf + s * .17, Z90); }); };
    board(-.33, .43, 'B02');                       // EP brake: two isolating cocks at the upper right
    cyl(gr, .055 * k, .17, BLK, X(-.49), .72, zf + s * .09); cyl(gr, .066 * k, .06, DKG, X(-.49), .79, zf + s * .09); D(-.355, .74, .06, .11, .19, .08, DKG); cyl(gr, .05 * k, .09, DKG, X(-.355), .745, zf + s * .12, Z90);
    cock(gr, X(-.24), .69, zf + s * .02, s, { k: .9 }); cock(gr, X(-.155), .69, zf + s * .02, s, { k: .9 }); cyl(gr, .045 * k, .09, DKG, X(-.195), .53, zf + s * .07, Z90);
    [-.47, -.39, -.31].forEach(u => D(u, .5, .04, .055, .11, .05, PLATE)); hose(gr, [[X(-.33), .62, zf + s * .06], [X(-.29), .76, zf + s * .13], [X(-.2), .8, zf + s * .09]], .011);
    board(.085, .33, 'B07'); D(.05, .7, .06, .17, .16, .08, BOX); cyl(gr, .04 * k, .09, DKG, X(.12), .56, zf + s * .07, Z90); D(.01, .53, .05, .08, .12, .06, PLATE);
    board(.525, .47, 'B01');                       // MR isolating cock top left, impulse valve top centre, parking brake right, L01 (air spring) bottom centre
    D(.38, .735, .05, .1, .06, .07, BOX); cock(gr, X(.36), .69, zf + s * .02, s, { h: 1 }); D(.4, .57, .04, .15, .13, .05, PLATE);
    D(.57, .79, .06, .13, .07, .09, BOX); cyl(gr, .014, .035, RED, X(.49), .79, zf + s * .07, X90); D(.68, .72, .06, .045, .11, .07, BLK); D(.55, .68, .05, .11, .08, .07, DKG);
    cock(gr, X(.655), .57, zf + s * .02, s, { k: .8 }); cyl(gr, .03, .05, BOX, X(.66), .47, zf + s * .06, Z90);
    cock(gr, X(.53), .47, zf + s * .02, s, { h: 1, k: .75 }); hose(gr, [[X(.36), .5, zf + s * .06], [X(.33), .4, zf + s * .1], [X(.33), .32, zf + s * .1]], .02, PLATE); hose(gr, [[X(.57), .7, zf + s * .09], [X(.6), .6, zf + s * .12], [X(.64), .66, zf + s * .09]], .009);
    tag(gr, 'MR', X(.36), .622, zf + s * .07, s, .05, .024); tag(gr, 'PB', X(.575), .57, zf + s * .02, s, .045, .024); tag(gr, 'L01', X(.45), .47, zf + s * .02, s, .05, .024);
    gr.children.slice(from).forEach(o => { o.userData.face = s; });   // viewer-bridge.js flies to this side of the part
  };
  const airUnit = (x0, x1, z, d) => {              // compressor with its cooler at x0 and the twin-tower dryer at x1
    g = eq('compressor', V); const L = x1 - x0, X = f => x0 + f * L;
    bx(g, L, .06, .06, BLK, (x0 + x1) / 2, .92, z - d * .38); bx(g, L, .06, .06, BLK, (x0 + x1) / 2, .92, z + d * .38);
    rb(g, .1, .6, d, BLK, X(.03), .64, z); bx(g, .012, .5, d * .86, dk(0x4A5058, .6, .5), X(.03) - .055, .64, z); for (let i = 0; i < 9; i++) bx(g, .016, .008, d * .86, BLK, X(.03) - .06, .43 + i * .053, z);
    cyl(g, .17, .3, std(0xA9B0B5, .7, .4), X(.33), .6, z, X90); cyl(g, .13, .32, std(0x8D959E, .7, .4), X(.52), .6, z, X90); [-1, 1].forEach(s => { cyl(g, .085, .22, std(0xBAC0C4, .7, .35), X(.33), .76, z + s * .12, [s * .5, 0, 0]); hose(g, [[X(.05), .62 + s * .14, z - .2], [X(.16), .62 + s * .16, z - .24], [X(.3), .7 + s * .06, z + s * .15]], .028, M.steel); });
    cyl(g, .075, .2, BLK, X(.5), .81, z - .12, X90); [0, 1].forEach(i => cyl(g, .065, .42, std(0xBFC5C9, .7, .35), X(.8 + i * .11), .62, z - .05)); rb(g, .24 * Math.min(1, L / 1.6), .07, .22, BLK, X(.855), .86, z - .05, .02); bx(g, .1, .34, .07, std(0xEEF0F1, .2, .5), X(.9), .64, z - d * .42); tag(g, 'DRYER', X(.9), .7, z - d * .42 - .036, -1, .09, .03);
    bx(g, .3, .02, d * .6, DKG, X(.42), .4, z);
  };
  const batteryBox = (x, w, kx) => {               // battery box with, on one end, the small box with two handles that is probably the battery disconnector
    g = eq('battery', V); const e = Math.sign(kx - x); rb(g, w, .6, 2.4, std(0xA39A8E, .4, .6), x, .64, 0, .02); SIDES.forEach(s => { bx(g, w * .94, .5, .015, std(0xB0A79B, .4, .6), x, .64, s * 1.205); [-.4, 0, .4].forEach(q => cyl(g, .018, .02, M.steel, x + q * w, .87, s * 1.215, Z90)); bx(g, .22, .1, .008, PLATE, x + w * .2, .72, s * 1.217); });
    bx(g, .3, .42, .5, std(0x9C9388, .4, .6), kx, .7, -.72); rb(g, .26, .3, .14, BOX, kx, .7, -1.04, .02); [-.09, .09].forEach(q => hose(g, [[kx + q, .78, -1.11], [kx + q, .77, -1.15], [kx + q, .63, -1.15], [kx + q, .62, -1.11]], .008, BLK)); [.76, .64].forEach(y => bx(g, .1, .06, .01, std(0xB8472F, .3, .6), kx, y, -1.113)); tag(g, 'BD', kx, .82, -1.11, -1, .06, .03);
  };
  const mainRes = (gr, x, r, l) => tankZ(gr, x, r, l, .94 - r);
  if (isM) {
    g = eq('ltc', V);                              // two cubicles, doors on the -z side, coolers on the +z side
    [-3.35, 3.35].forEach((x, i) => {
      rb(g, 1.83, .6, 1.95, BOX, x, .64, -.27); bx(g, 1.7, .52, .02, BOX2, x, .64, -1.25); [[-1, 1], [1, -1]].forEach(([a]) => bx(g, 1.0, .012, .012, PLATE, x, .62, -1.264, [0, 0, a * .4]));
      bx(g, .42, .13, .012, DKG, x - .45, .82, -1.264); [-.78, .78].forEach(q => [-.16, .16].forEach(y => bx(g, .05, .04, .03, M.steel, x + q, .64 + y, -1.265))); bx(g, .18, .1, .012, PLATE, x + .5, .82, -1.264); bx(g, .24, .025, .02, M.steel, x + .1, .84, -1.268); if (!i) tag(g, 'UNIT-1', x + .1, .75, -1.262, -1, .2, .05);
    });
    [[2.12, .5], [-4.42, .22]].forEach(([x, w]) => { rb(g, w, .24, .34, std(0xDDE1E4, .1, .5), x, .82, -1.1); hose(g, [[x + (x > 0 ? .3 : .12), .5, -1.1], [x + .12, .58, -1.12], [x, .72, -1.1]], .035, DKG); });
    rb(g, .42, .5, .42, BOX2, -4.86, .67, -1.05); rb(g, .35, .42, .03, BOX, -4.86, .67, -1.265); bx(g, .2, .07, .012, DKG, -4.84, .8, -1.285); [-.08, .08].forEach(q => bx(g, .07, .05, .012, std(0xC9764A, .2, .6), -4.86 + q, .7, -1.285)); cyl(g, .02, .02, M.steel, -4.99, .64, -1.285, Z90); tag(g, 'DC LINK EARTHING', -4.86, .58, -1.283, -1, .28, .04);
    waterTank(0);
    g = eq('bcr', V); rb(g, .56, .56, 1.5, std(0x8A7A66, .6, .5), 1.4, .66, -.42); for (let i = 0; i < 9; i++) bx(g, .58, .014, 1.52, std(0x20150C, .4, .6), 1.4, .44 + i * .052, -.42);
    g = eq('bcr_fan', V); cyl(g, .25, .26, std(0x4A4F57, .5, .5), 1.4, .7, .72); cyl(g, .2, .02, BLK, 1.4, .56, .72); for (let i = 0; i < 6; i++) bx(g, .18, .012, .05, std(0x9AA3AD, .6, .5), 1.4 + Math.cos(i * TAU / 6) * .09, .552, .72 + Math.sin(i * TAU / 6) * .09, [0, -i * TAU / 6, 0]); hose(g, [[1.4, .72, .55], [1.4, .7, .42], [1.4, .7, .3]], .11, std(0x4A4F57, .5, .5));
    g = eq('cc415', V); rb(g, .5, .4, .5, std(0x4F5B6B, .5, .5), .76, .74, .95); bx(g, .3, .12, .01, PLATE, .76, .8, 1.206);
    g = eq('line_reactor', V); rb(g, .5, .4, .7, std(0x4A4F57, .5, .5), 2.08, .72, .3); for (let i = 0; i < 5; i++) cyl(g, .27, .03, std(0xB87333, .85, .4), 2.08, .58 + i * .05, .3); [-.18, .18].forEach(z => bx(g, .4, .05, .05, std(0x9AA3AD, .8, .4), 2.08, .94, .3 + z));
    g = eq('converter_cooler', V);
    [-3.35, 3.35].forEach(x => { rb(g, 1.5, .54, .34, std(0x5B6676, .55, .45), x, .65, .98); for (let i = 0; i < 22; i++) bx(g, .012, .46, .02, BLK, x - .68 + i * .065, .65, 1.16); cyl(g, .08, .22, std(0x2B6A68, .5, .5), x - Math.sign(x) * .84, .55, .98, X90); hose(g, [[x - Math.sign(x) * .84, .62, .98], [x - Math.sign(x) * .86, .8, .85], [x - Math.sign(x) * .8, .82, .7]], .03); });
    g = eq('reservoir', V); mainRes(g, -1.89, .22, 1.5); mainRes(g, -1.22, .22, 1.5); twin(g, -5.42);
    g = eq('ep_panel', V); endPanel(g, -4.72, .2); endPanel(g, 4.73); rb(g, .5, .5, .5, BOX, .76, .67, -.95); bx(g, .4, .4, .02, BOX2, .76, .67, -1.21);   // the middle panel is on SSB's drawing, not on ICF's
  }
  if (isT) {
    g = eq('transformer', V);                      // Secheron: bolted cover, cable terminals under a white cover on the -z side
    rb(g, 1.62, .5, 2.2, BLK, -3.03, .57, 0, .02); rb(g, 1.72, .035, 2.3, DKG, -3.03, .8, 0, .02); for (let i = 0; i < 13; i++) SIDES.forEach(s => cyl(g, .013, .025, M.steel, -3.81 + i * .13, .826, s * 1.11));
    for (let i = 0; i < 7; i++) { cyl(g, .036, .12, std(0x8C7F6C, .3, .7), -3.66 + i * .21, .87, -.98); } rb(g, 1.66, .16, .2, std(0xDDE1E4, .1, .5), -3.03, .91, -1.2, .02);
    [[-3.45, .44, .22], [-2.62, .3, .2]].forEach(([x, w, h]) => bx(g, w, h, .012, RED, x, .58, -1.107)); [[-3.45, .34], [-2.62, .2]].forEach(([x, w]) => bx(g, w, .012, .014, PLATE, x, .62, -1.108));
    [-3.4, -2.7].forEach(x => { cyl(g, .05, .1, std(0xC7B79A, .1, .4), x, .88, .3); });
    g = eq('tx_conservator', V); cyl(g, .13, 1.3, BLK, -3.1, .7, 1.24 - .02, X90); rb(g, .14, .12, .14, std(0xC4B27A, .3, .5), -2.3, .74, 1.2); hose(g, [[-2.44, .72, 1.22], [-2.36, .73, 1.21], [-2.3, .74, 1.2]], .025, M.steel);
    cyl(g, .055, .2, std(0xF2F4F5, .1, .4), -3.98, .6, -1.02); cyl(g, .062, .025, PLATE, -3.98, .71, -1.02); cyl(g, .062, .025, PLATE, -3.98, .49, -1.02); bx(g, .035, .12, .012, std(0xB65A4A, .1, .4), -3.98, .6, -1.074); hose(g, [[-3.98, .72, -1.02], [-3.98, .8, -1.0], [-3.86, .81, -.95]], .018, M.steel);   // silica gel breather, outer end
    g = eq('tx_cooler', V); rb(g, .95, .5, 1.1, std(0x5F6A66, .5, .5), -1.62, .64, .55); for (let i = 0; i < 14; i++) bx(g, .02, .44, .02, BLK, -2.03 + i * .063, .64, 1.11); cyl(g, .11, .3, std(0x2B6A68, .5, .5), -1.75, .6, -.45, X90); hose(g, [[-2.2, .5, -.8], [-1.95, .52, -.95], [-1.5, .5, -1.0], [-1.25, .5, -.8], [-1.2, .5, -.2]], .05, BLK); rb(g, .12, .16, .12, BOX2, -1.5, .5, -1.0); bx(g, .03, .5, .5, DKG, -1.12, .62, -.95);
    rb(g, .24, .26, .12, std(0xDDE1E4, .1, .5), -1.38, .74, -1.16); hose(g, [[-1.26, .72, -1.16], [-1.16, .78, -1.18], [-1.0, .84, -1.2]], .012);   // white junction box between the transformer and the ACU
    g = eq('acu', V);                              // from the transformer end: radiator, narrow cubicle, main cubicle, cubicle with the shore supply socket
    const zc = -.4, zd = 1.7, zf = zc - zd / 2; rb(g, 3.08, .6, zd, BOX, 1.09, .64, zc, .02);
    bx(g, .5, .52, .02, BLK, -.18, .64, zf - .008); for (let i = 0; i < 16; i++) bx(g, .47, .008, .012, PLATE, -.18, .4 + i * .032, zf - .022);
    [[.33, .43], [1.285, 1.42], [2.32, .57]].forEach(([x, w]) => bx(g, w, .52, .02, BOX2, x, .64, zf - .008)); [[.33, .2, .17], [.95, .22, .12], [1.7, .2, .1], [2.2, .22, .24]].forEach(([x, w, h], i) => bx(g, w, h, .01, i === 1 ? DKG : PLATE, x, .64, zf - .022)); [.2, .46, 2.07, 2.56].forEach(x => bx(g, .015, .14, .025, M.steel, x, .6, zf - .03));
    cyl(g, .07, .1, BOX, 2.52, .85, zf - .06, Z90); cyl(g, .05, .14, std(0xAFC6CC, .4, .4), 2.52, .76, zf - .1); tag(g, 'SHORE SUPPLY', 2.24, .87, zf - .02, -1, .22, .04);
    waterTank(3.38);
    g = eq('reservoir', V); mainRes(g, 4.14, .19, 1.4); tankZ(g, -4.74, .2, .5, .7, TANK, -.8);
    g = eq('ep_panel', V); endPanel(g, -4.72, .45); endPanel(g, 4.7); skid(g, 1.1, 2.1, 1, 1.16);
  }
  if (isD) {
    airUnit(-3.14, -.6, .42, 1.1);
    batteryBox(.75, 1.73, 1.79); waterTank(2.42);
    g = eq('charger', V); rb(g, .9, .5, .9, std(0x3E4C5E, .55, .45), 3.5, .68, 0); for (let i = 0; i < 7; i++) SIDES.forEach(s => bx(g, .03, .38, .04, DKG, 3.17 + i * .11, .68, s * .45));
    g = eq('reservoir', V); mainRes(g, -3.55, .32, 2.1); twin(g, -5.42);
    g = eq('ep_panel', V); endPanel(g, -4.55); endPanel(g, 4.76); skid(g, -1.53, 2.2, -1, -1.16);
  }
  if (isN) {
    waterTank(-2.9); batteryBox(.95, 1.5, .02); airUnit(1.86, 3.1, 0, 1.5);
    g = eq('cc415', V); rb(g, .7, .45, .9, std(0x4F5B6B, .5, .5), -3.72, .7, 0); SIDES.forEach(s => bx(g, .4, .14, .01, PLATE, -3.72, .76, s * .456));
    g = eq('reservoir', V); mainRes(g, 3.5, .3, 2.0);
    g = eq('ep_panel', V); endPanel(g, -4.7); endPanel(g, 4.7); skid(g, -1.2, 1.9, -1, -1.16);
  }
  { g = eq('bio_tank', V); (isD ? [-10.6] : [-10.6, 10.6]).forEach(x => (isD ? [-1] : SIDES).forEach(s => { rb(g, 1.3, .5, .5, std(0x8D8A6E, .6, .5), x, .7, s * 1.02, .06); cyl(g, .05, .1, DKG, x - .35, .98, s * 1.0); cyl(g, .04, .1, M.steel, x + .4, .45, s * 1.22, Z90); })); }
  const BAKED = ['ltc', 'bcr', 'bcr_fan', 'cc415', 'line_reactor', 'converter_cooler', 'reservoir', 'ep_panel', 'water_tank', 'transformer', 'tx_conservator', 'tx_cooler', 'acu', 'compressor', 'battery', 'charger', 'bio_tank', 'door_operator'];
  parts.forEach(p => { if (BAKED.includes(p.id)) bake(p.g); });
  g = eq('iv_coupler', V);
  ends.forEach(e => [-.5, .5].forEach(z => add(g, rbox(.45, .32, .42, .05), std(0x39414A, .5, .55), e * 10.6, .84, z)));
  const perf = tex(64, 64, (c, w, h) => { c.fillStyle = '#fff'; c.fillRect(0, 0, w, h); c.fillStyle = '#000'; for (let y = 4; y < h; y += 8) for (let x = 4 + ((y / 8) % 2) * 4; x < w; x += 8) { c.beginPath(); c.arc(x, y, 2.2, 0, TAU); c.fill(); } }, [14, 4]);
  g = newPart('shroud', [0, -1.9, 0]);
  [-5.95, 5.95].forEach(x => add(g, new THREE.BoxGeometry(.02, .55, 2.4), new THREE.MeshStandardMaterial({ color: C(0x3B4048), metalness: .7, roughness: .5, alphaMap: perf, alphaTest: .5, transparent: false, side: THREE.DoubleSide }), x, .68, 0));

  /* ── L5 bogies ── */
  [-7.45, 7.45].forEach(bx => {
    const root = new THREE.Group(); root.position.x = bx; coachGroup.add(root);
    const res = buildBogie(root, { trailer: !isM, type: type, bogie: bx > 0 ? 1 : 2 });
    res.comps.forEach(c => parts.push({ g: c.g, vec: new V3(c.vec[0], c.vec[1] - 2.55, c.vec[2]), layer: 5, id: c.id, bogieRoot: root }));
    res.spin.forEach(s => { s.obj.userData.spin = true; spinners.push(s); });
  });
  redrawDecals();
  oheParts.forEach(r => parts.push(r)); ohePicks.forEach(m => picks.push(m));
  scene.updateMatrixWorld(true);
  parts.forEach(p => { p.center = new THREE.Box3().setFromObject(p.g).getCenter(new V3()); });
}

function buildTrack() {
  trackGroup = new THREE.Group(); scene.add(trackGroup);
  const gravel = tex(256, 256, (c, w, h) => { c.fillStyle = '#8B8C8C'; c.fillRect(0, 0, w, h); for (let i = 0; i < 2600; i++) { const v = 90 + Math.random() * 110 | 0; c.fillStyle = `rgb(${v},${v},${v - 4})`; c.beginPath(); c.arc(Math.random() * w, Math.random() * h, 1 + Math.random() * 2.4, 0, TAU); c.fill(); } }, [200, 3]);
  gravelTex = gravel;
  const balMat = new THREE.MeshStandardMaterial({ map: gravel, roughness: 1 });
  const bal = new THREE.Mesh(new THREE.BoxGeometry(400, .5, 4.4), balMat);
  bal.position.y = -.55; bal.receiveShadow = true; trackGroup.add(bal);
  [-1, 1].forEach(sg => { const sh = new THREE.Mesh(new THREE.BoxGeometry(400, .3, 1.1), balMat); sh.position.set(0, -.52, sg * 2.65); sh.rotation.x = -sg * .42; sh.receiveShadow = true; trackGroup.add(sh); });      // sloping ballast shoulders
  const trough = new THREE.Mesh(new THREE.BoxGeometry(400, .2, .34), std(0x8D9096, 0, .9)); trough.position.set(0, -.4, 3.0); trough.receiveShadow = true; trackGroup.add(trough);                         // signal-cable trough
  const lid = new THREE.Mesh(new THREE.BoxGeometry(400, .03, .36), std(0x6E7176, 0, .9)); lid.position.set(0, -.285, 3.0); lid.receiveShadow = true; trackGroup.add(lid);
  const rm = std(0x8A9099, .9, .4);
  [-.838, .838].forEach(z => {
    [[.04, .07, -.02], [.1, .02, -.09], [.025, .15, -.1595]].forEach(([h, w, y]) => { const m = new THREE.Mesh(new THREE.BoxGeometry(400, h, w), rm); m.position.set(0, y, z); m.castShadow = true; m.receiveShadow = true; trackGroup.add(m); });
  });
  const sl = new THREE.InstancedMesh(new THREE.BoxGeometry(.26, .2, 2.6), std(0x7C7F83, .1, .9), 667);
  const mm = new THREE.Matrix4(); for (let i = 0; i < 667; i++) { mm.makeTranslation(-200 + i * .6, -.27, 0); sl.setMatrixAt(i, mm); } sl.receiveShadow = true; sl.castShadow = true; trackGroup.add(sl); sleepers = sl;
  trackFit = [];                                                                                        // rail pads and spring clips, one set per sleeper
  const fit = (geo, mat, offs) => { const im = new THREE.InstancedMesh(geo, mat, 667 * offs.length); im.castShadow = false; im.receiveShadow = true; trackGroup.add(im); trackFit.push({ im, offs }); };
  fit(new THREE.BoxGeometry(.2, .014, .22), std(0x1F2327, 0, .9), [[0, -.165, -.838], [0, -.165, .838]]);
  fit(new THREE.BoxGeometry(.05, .03, .045), std(0x9AA3AD, .8, .4), [[0, -.135, -.925], [0, -.135, -.751], [0, -.135, .751], [0, -.135, .925]]);
  [30, 90, 150, 210, 270, 330, 390, 450].forEach(b => { const o = new THREE.Group(); const tag = new THREE.Mesh(new THREE.BoxGeometry(.55, .035, .3), std(0xE5B800, .2, .6)); tag.position.set(0, -.15, 0); const cap = new THREE.Mesh(new THREE.BoxGeometry(.4, .012, .2), std(0x1B1F24, .3, .5)); cap.position.set(0, -.13, 0); o.add(tag, cap); trackGroup.add(o); scen.push({ o, base: b % 400 }); });   // Kavach RFID tags between the rails
  const sh = new THREE.Mesh(new THREE.PlaneGeometry(160, 40), new THREE.ShadowMaterial({ opacity: .22 })); sh.rotation.x = -Math.PI / 2; sh.position.y = -.81; sh.receiveShadow = true; trackGroup.add(sh);
  groundMesh = new THREE.Mesh(new THREE.PlaneGeometry(2400, 2400), new THREE.MeshStandardMaterial({ color: C(0x0A0E14), roughness: 1, metalness: 0 }));
  groundMesh.rotation.x = -Math.PI / 2; groundMesh.position.y = -.84; groundMesh.receiveShadow = true; groundMesh.visible = false; trackGroup.add(groundMesh);
  const mastM = std(0x6E7680, .6, .5);                                   // trackside scenery that scrolls past when the train runs
  buildOHE();
  [30, 130, 230, 330].forEach((b, k) => { const o = new THREE.Group(), col = k % 2 ? 0xFF3B30 : 0x2ECC71; const pole = new THREE.Mesh(new THREE.CylinderGeometry(.04, .04, 3.4, 8), mastM); pole.position.set(0, 1.0, 3.5); const head = new THREE.Mesh(new THREE.BoxGeometry(.3, .8, .2), std(0x15181C, .3, .6)); head.position.set(0, 2.9, 3.5);
    const lens = new THREE.Mesh(new THREE.CircleGeometry(.1, 16), new THREE.MeshBasicMaterial({ color: C(col) })); lens.position.set(0, 3.0, 3.4); lens.rotation.y = Math.PI; o.add(pole, head, lens);
    const gl = glowAt(o, 0, 3.0, 3.3, 1.2, col, .3, 1, false, scenGlows); gl.m.opacity = .3; trackGroup.add(o); scen.push({ o, base: b }); });
  [0, 100, 200, 300].forEach(b => { const o = new THREE.Group(), km = new THREE.Mesh(new THREE.BoxGeometry(.14, .6, .34), std(0xE9ECEF, .1, .7)); km.position.set(0, 0, 3.2); km.castShadow = true; o.add(km); trackGroup.add(o); scen.push({ o, base: b }); });
  stepScenery();
}
function buildOHE() {                                                      // overhead line: ten 40 m spans, each a mast, cantilever, contact and messenger wires, droppers and return wire
  oheRoot = new THREE.Group(); scene.add(oheRoot);
  const p0 = parts.length, k0 = picks.length, NS = { noShadow: true };
  const steel = std(0x6E7680, .6, .5), cop = new THREE.MeshStandardMaterial({ color: C(0xB87333), metalness: .9, roughness: .4 }), ins = new THREE.MeshStandardMaterial({ color: C(0x9A5B2E), metalness: .1, roughness: .35 }), conc = std(0x8D9096, 0, .9), wire = std(0x8D959E, .8, .5);
  const rod = (g, a, b, r, m, o) => { const d = b.clone().sub(a), mesh = addMesh(g, new THREE.CylinderGeometry(r, r, d.length(), 8), m, (a.x + b.x) / 2, (a.y + b.y) / 2, (a.z + b.z) / 2, null, o); mesh.quaternion.setFromUnitVectors(new V3(0, 1, 0), d.normalize()); return mesh; };
  for (let k = 0; k < 10; k++) {
    const u = new THREE.Group(); oheRoot.add(u); scen.push({ o: u, base: k * 40 });
    const st0 = k % 2 ? -.2 : .2, st1 = -st0, zc = x => st0 + (st1 - st0) * x / 40, my = x => 6.95 - 2 * (x / 40) * (1 - x / 40);
    let g = newPart('ohe_mast', [0, 0, 0], u);
    [-1, 1].forEach(sg => addMesh(g, new THREE.BoxGeometry(.26, 8.4, .025), steel, 0, 3.6, -3.1 + sg * .135));             // I-section mast: two flanges and a web
    addMesh(g, new THREE.BoxGeometry(.025, 8.4, .27), steel, 0, 3.6, -3.1); addMesh(g, new THREE.BoxGeometry(.7, .6, .7), conc, 0, -.55, -3.1); addMesh(g, new THREE.BoxGeometry(.46, .035, .46), steel, 0, -.2, -3.1);
    [[-1, -1], [-1, 1], [1, -1], [1, 1]].forEach(([a, b]) => { addMesh(g, new THREE.CylinderGeometry(.02, .02, .1, 6), steel, a * .19, -.12, -3.1 + b * .19); addMesh(g, new THREE.CylinderGeometry(.034, .034, .02, 6), steel, a * .19, -.07, -3.1 + b * .19); });
    addMesh(g, new THREE.BoxGeometry(.25, .06, .4), steel, 0, -.12, -3.1, null, { noShadow: true}); [-1, 1].forEach(sg => addMesh(g, new THREE.BoxGeometry(.012, .3, .08), steel, sg * .05, .06, -3.1));        // base gussets
    for (let y = .6; y < 3.2; y += .38) addMesh(g, new THREE.BoxGeometry(.2, .018, .05), steel, 0, y, -2.955, null, { noShadow: true });   // step bolts
    addMesh(g, new THREE.BoxGeometry(.3, .035, .32), steel, 0, 7.82, -3.1);                                                                // cap plate
    [[-.1, 7.2], [.1, 7.2]].forEach(([x, y]) => addMesh(g, new THREE.BoxGeometry(.018, .28, .22), steel, x, y, -2.98));                    // cantilever bracket plates
    g = newPart('ohe_cantilever', [0, 0, 0], u);
    rod(g, new V3(0, 7.2, -3.1), new V3(0, 7.2, -.2), .04, steel); rod(g, new V3(0, 6.3, -3.1), new V3(0, 7.15, -1.6), .03, steel);
    addMesh(g, new THREE.CylinderGeometry(.07, .07, .5, 10), ins, 0, 6.95, -.35); for (let i = 0; i < 3; i++) addMesh(g, new THREE.CylinderGeometry(.11, .11, .012, 12), ins, 0, 6.85 + i * .1, -.35);
    rod(g, new V3(0, 5.95, -3.1), new V3(0, 5.62, zc(0)), .028, steel); addMesh(g, new THREE.CylinderGeometry(.06, .06, .3, 10), ins, 0, 5.98, -2.8, [Math.PI / 2, 0, 0]);
    g = newPart('ohe_catenary', [0, 0, 0], u);
    const pts = []; for (let i = 0; i <= 8; i++) { const x = i * 5; pts.push(new V3(x, my(x), zc(x))); }
    addMesh(g, new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), 24, .012, 6, false), wire, 0, 0, 0, null, NS);
    g = newPart('ohe_contact', [0, 0, 0], u); rod(g, new V3(0, 5.58, zc(0)), new V3(40, 5.58, zc(40)), .013, cop, NS);
    g = newPart('ohe_dropper', [0, 0, 0], u); for (let x = 5; x <= 35; x += 5) rod(g, new V3(x, 5.58, zc(x)), new V3(x, my(x), zc(x)), .005, wire, NS);
    g = newPart('ohe_steady_arm', [0, 0, 0], u);
    rod(g, new V3(0, 5.66, zc(0)), new V3(0, 6.5, -1.9), .022, steel, NS); addMesh(g, new THREE.BoxGeometry(.12, .07, .06), steel, 0, 5.6, zc(0), null, NS); addMesh(g, new THREE.CylinderGeometry(.035, .035, .06, 10), steel, 0, 6.5, -1.9, [0, 0, Math.PI / 2], NS);
    g = newPart('ohe_signage', [0, 0, 0], u);
    const plate = new THREE.MeshStandardMaterial({ map: tex(128, 256, (c, w, h) => { c.fillStyle = '#FFFFFF'; c.fillRect(0, 0, w, h); c.fillStyle = '#C8201A'; c.fillRect(0, 0, w, h * .56); c.fillStyle = '#fff'; c.font = '700 20px sans-serif'; c.textAlign = 'center'; c.fillText('DANGER', w / 2, 34); c.font = '700 26px sans-serif'; c.fillText('25 kV', w / 2, 74); c.beginPath(); c.moveTo(w * .56, 88); c.lineTo(w * .38, 124); c.lineTo(w * .5, 124); c.lineTo(w * .42, 140); c.lineTo(w * .62, 106); c.lineTo(w * .5, 106); c.closePath(); c.fill(); c.fillStyle = '#0B1A2E'; c.font = '700 17px sans-serif'; c.fillText('OHE', w / 2, 182); c.fillText(String(120 + k * 2) + '/' + String(10 + k), w / 2, 210); c.strokeStyle = '#0B1A2E'; c.lineWidth = 3; c.strokeRect(2, 2, w - 4, h - 4); }), roughness: .5, metalness: .2 });
    addMesh(g, new THREE.BoxGeometry(.26, .5, .01), plate, 0, 3.55, -2.94, null, NS);
    g = newPart('ohe_return', [0, 0, 0], u); rod(g, new V3(0, 8.0, -3.4), new V3(40, 8.0, -3.4), .015, steel, NS); addMesh(g, new THREE.CylinderGeometry(.04, .04, .25, 8), ins, 0, 7.92, -3.25); rod(g, new V3(0, 7.8, -3.1), new V3(0, 7.95, -3.3), .02, steel, NS);
    g = newPart('ohe_bond', [0, 0, 0], u);
    addMesh(g, new THREE.TubeGeometry(new THREE.CatmullRomCurve3([new V3(.25, -.1, -2.82), new V3(.25, -.26, -2.3), new V3(.25, -.27, -1.4), new V3(.25, -.05, -.88)]), 24, .013, 6, false), M.rubber, 0, 0, 0, null, NS);
    addMesh(g, new THREE.BoxGeometry(.05, .06, .05), steel, .25, -.1, -2.82, null, NS); addMesh(g, new THREE.BoxGeometry(.05, .04, .05), steel, .25, -.045, -.87, null, NS);
    if (k % 5 === 0) {
      g = newPart('ohe_counterweight', [0, 0, 0], u);
      addMesh(g, new THREE.CylinderGeometry(.17, .17, .05, 20), steel, 0, 7.0, -2.85, [0, 0, Math.PI / 2], NS); addMesh(g, new THREE.CylinderGeometry(.03, .03, .16, 8), steel, 0, 7.0, -2.95, [0, 0, Math.PI / 2], NS);
      rod(g, new V3(0, 6.83, -2.85), new V3(0, 3.7, -2.85), .01, wire, NS); rod(g, new V3(0, 7.17, -2.85), new V3(7, 7.17, -2.85), .01, wire, NS); addMesh(g, new THREE.CylinderGeometry(.04, .04, .4, 10), ins, 3.2, 7.17, -2.85, [0, 0, Math.PI / 2], NS);
      for (let i = 0; i < 8; i++) addMesh(g, new THREE.CylinderGeometry(.21, .21, .11, 16), conc, 0, 3.55 - i * .12, -2.85, null, NS);
      rod(g, new V3(0, 2.5, -2.85), new V3(0, 3.7, -2.85), .035, steel, NS);
    }
    if (k === 3) {
      g = newPart('ohe_switch', [0, 0, 0], u);
      addMesh(g, new THREE.BoxGeometry(.3, .45, .18), std(0x4F5B6B, .5, .5), .12, 1.9, -2.86); addMesh(g, new THREE.CylinderGeometry(.015, .015, .3, 8), steel, .12, 2.0, -2.74, [Math.PI / 2, 0, 0], NS);
      rod(g, new V3(.12, 2.1, -2.84), new V3(.12, 7.45, -2.84), .016, steel, NS); rod(g, new V3(0, 7.45, -3.1), new V3(.6, 7.45, -3.1), .03, steel, NS); rod(g, new V3(.6, 7.45, -3.1), new V3(.6, 7.45, -1.4), .03, steel, NS);
      [-2.5, -1.7].forEach(z => { addMesh(g, new THREE.CylinderGeometry(.06, .07, .3, 10), ins, .6, 7.6, z, null, NS); for (let i = 0; i < 3; i++) addMesh(g, new THREE.CylinderGeometry(.1, .1, .012, 12), ins, .6, 7.55 + i * .07, z, null, NS); });
      rod(g, new V3(.6, 7.78, -2.5), new V3(.6, 7.9, -1.7), .02, cop, NS);
    }
  }
  oheParts = parts.splice(p0); ohePicks = picks.splice(k0);
}
function stepScenery() {
  const L = 400;
  if (sleepers) { const mm = new THREE.Matrix4(); for (let i = 0; i < 667; i++) { const x = (((i * .6 - state.runX) % L) + L) % L - 200; mm.makeTranslation(x, -.27, 0); sleepers.setMatrixAt(i, mm); trackFit.forEach(f => f.offs.forEach((o, j) => { mm.makeTranslation(x + o[0], o[1], o[2]); f.im.setMatrixAt(i * f.offs.length + j, mm); })); } sleepers.instanceMatrix.needsUpdate = true; trackFit.forEach(f => { f.im.instanceMatrix.needsUpdate = true; }); }
  if (gravelTex) gravelTex.offset.x = (state.runX / 2) % 1;
  scen.forEach(c => { c.o.position.x = (((c.base - state.runX) % L) + L) % L - 200; });
}

/* ───────────────────────── materials per mode / selection ───────────────────────── */
const derived = new Map();
function variant(base, kind) {
  const k = base.uuid + kind; if (derived.has(k)) return derived.get(k);
  let m;
  if (kind === 'hi' || kind === 'hv') { m = base.clone(); if (m.emissive) { m.emissive = base.color ? base.color.clone() : C(0xFFFFFF); m.emissiveIntensity = kind === 'hi' ? 0.55 : 0.3; } }   // glow in the part's own hue, so blue stays blue (an orange glow turned the blue swoosh pink)
  else if (kind === 'xr') { m = base.clone(); m.transparent = true; m.opacity = base.userData.isGlass ? 0.1 : 0.14; m.depthWrite = false; }
  else if (kind === 'bp') { m = new THREE.MeshStandardMaterial({ color: C(state.dark ? 0x17325E : 0xEAF0FA), roughness: .9, metalness: 0, transparent: !!base.transparent, opacity: base.transparent ? .35 : 1, side: base.side }); }
  derived.set(k, m); return m;
}
function matFor(mesh) {
  let m = mesh.userData.m0; const id = mesh.userData.comp, layer = (COMP_MAP[id] || { layer: 2 }).layer;
  if (state.mode === 'blueprint') m = variant(m, 'bp');
  else if (state.mode === 'xray' && (layer <= 2 || id === 'floor' || id === 'underframe' || id === 'cover_sheet')) m = variant(m, 'xr');
  if (id === state.sel) m = variant(m, 'hi'); else if (id === state.hov) m = variant(m, 'hv');
  if (window.__vbTint) m = window.__vbTint(mesh, m);   // NIDAAN: case highlight tones (viewer-bridge.js)
  return m;
}
let edgesBuilt = false;
function applyMaterials() {
  wake();
  picks.forEach(m => { m.material = matFor(m); });
  if (state.edges || state.mode === 'blueprint') {
    if (!edgesBuilt) { picks.forEach(m => { if (m.isInstancedMesh || !m.geometry || m.geometry.attributes.position.count > 20000) return; const l = new THREE.LineSegments(new THREE.EdgesGeometry(m.geometry, 28), new THREE.LineBasicMaterial({ color: 0x1B2B45, transparent: true, opacity: .45 })); l.userData.edge = true; m.add(l); }); edgesBuilt = true; }
    picks.forEach(m => m.children.forEach(c => { if (c.userData.edge) { c.visible = true; c.material.color.setHex(state.mode === 'blueprint' ? (state.dark ? 0x6FB0FF : 0x103E8F) : 0x1B2B45); c.material.opacity = state.mode === 'blueprint' ? .85 : .4; } }));
  } else picks.forEach(m => m.children.forEach(c => { if (c.userData.edge) c.visible = false; }));
}
function setMode(mode) {
  state.mode = mode;
  const p = PAINT_MODES[mode] || PAINT_MODES.classic;
  M.white.color.copy(C(p.white)); M.blue.color.copy(C(p.blue)); M.roof.color.copy(C(p.roof)); M.door.color.copy(C(p.door)); M.pin.color.copy(C(p.pin));
  M.white.metalness = p.met; M.white.roughness = p.rough; M.door.metalness = p.met; M.door.roughness = p.rough;
  NM.white.color.copy(M.white.color); NM.white.metalness = p.met; NM.white.roughness = p.rough; NM.blue.color.copy(M.blue.color);
  derived.forEach((v, k) => { if (!k.endsWith('bp')) derived.delete(k); });
  if (decals.length) redrawDecals();
  document.querySelectorAll('#modes button').forEach(b => b.classList.toggle('on', b.dataset.mode === mode));
  applyMaterials();
}

/* ───────────────────────── the whole train (run mode): the 8, 16 or 20 coaches of FORMATION, cloned from one build of each type ───────────────────────── */
let consist = null, consistInfo = [], poolLights = [], lodNose = null, consistSig = '';
const PITCH = 24.1;                                                // coach spacing: the two half-couplers meet at the joint
function cloneTemplate(root) {
  const src = []; root.traverse(o => src.push(o));
  const saved = src.map(o => { const m = o.userData.m0; if (m) delete o.userData.m0; return m; });       // Object3D.clone would JSON-copy the material held here
  const c = root.clone(true), dst = []; c.traverse(o => dst.push(o));
  src.forEach((o, i) => { if (saved[i]) { o.userData.m0 = saved[i]; dst[i].userData.m0 = saved[i]; } });
  return { c, map: new Map(src.map((o, i) => [o, dst[i]])) };
}
function makeLOD(T) {                                              // a few boxes stand in for coaches far from the camera
  const g = new THREE.Group(), isD = T === 'DTC', L = isD ? NOSE.x0 + 11.55 : 23.1, cx = isD ? (NOSE.x0 - 11.55) / 2 : 0;
  const bx = (w, h, d, m, x, y, z) => { const o = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), m); o.position.set(x, y, z); g.add(o); return o; };
  bx(L, 2.45, 3.2, M.white, cx, 2.32, 0); bx(L, .26, 3.24, M.blue, cx, 1.2, 0); bx(L, .13, 3.24, M.blue, cx, 3.52, 0); bx(L, .25, 2.8, M.roof, cx, 3.72, 0);
  [1, -1].forEach(s => bx(L - 3, .9, .02, M.rubber, cx, 2.5, s * 1.615));
  bx(22, .45, 2.6, M.dark, 0, 1.0, 0); [-7.45, 7.45].forEach(x => bx(3.4, .8, 2.3, M.dark, x, .48, 0));
  if (isD) {
    if (!lodNose) lodNose = { w: loft(nP, 28, 60, 0, 1, -Math.PI / 2, Math.PI * 1.5), b: [1, -1].map(sg => loft((t, p) => nSide(t, -1 + (fBL(t) + 1) * p, sg), 30, 30, 0, 1, 0, 1, 1.009)) };
    g.add(new THREE.Mesh(lodNose.w, NM.white)); lodNose.b.forEach(b => g.add(new THREE.Mesh(b, NM.blue)));
  }
  return g;
}
function buildConsist() {
  const keep = { type: state.type, variant: state.variant }, main = coachGroup, tpl = {}, allLamps = [];
  try {
    ['DTC', 'MC', 'TC', 'NDTC'].forEach(T => {
      const holder = new THREE.Group(); coachGroup = holder; state.type = T; state.variant = 'cc';
      clearCoach(); buildCoach(T);
      tpl[T] = { root: holder, parts: parts.slice(), picks: picks.slice(), lights: lights.slice(), glows: glows.slice(), decals: decals.slice(), mk: { mats: markerRefs.mats.slice(), glows: markerRefs.glows.slice() }, flash: flashRefs.slice() };
      allLamps.push(...lamps);
    });
  } finally { coachGroup = main; state.type = keep.type; state.variant = keep.variant; pan = null; seatParts = {}; }
  consist = new THREE.Group(); scene.add(consist);
  parts.length = 0; picks.length = 0; spinners.length = 0; fans.length = 0; lights.length = 0; glows.length = 0; decals.length = 0; lamps.length = 0; flashRefs.length = 0; markerRefs.mats.length = 0; markerRefs.glows.length = 0;
  lamps.push(...allLamps); consistInfo = [];
  FORMATION.forEach((T, i) => {
    const t = tpl[T], rot = T === 'DTC' ? i > 0 : i < Math.min(8, FORMATION.length / 2), { c, map } = cloneTemplate(t.root), info = { i, T, root: c, picks: [], lod: makeLOD(T) };
    c.position.x = info.lod.position.x = -i * PITCH; if (rot) c.rotation.y = info.lod.rotation.y = Math.PI;        // NIDAAN: as in ICF's formation, every electrical-panel (and pantograph) end looks to the nearer cab; on 16 and 20 cars the turn is between C8 and C9
    consist.add(c, info.lod);
    t.parts.forEach(q => { if (q.id.startsWith('ohe_')) return; const cx = q.center ? q.center.clone() : new V3(); if (rot) { cx.x = -cx.x; cx.z = -cx.z; } cx.x += c.position.x; parts.push({ g: map.get(q.g), vec: q.vec, layer: q.layer, id: q.id, center: cx, hide: q.hide, coach: i }); });
    t.picks.forEach(m => { if (m.userData.comp && m.userData.comp.startsWith('ohe_')) return; const cm = map.get(m); if (cm) info.picks.push(cm); });
    c.traverse(o => { if (o.userData.spin) spinners.push({ obj: o }); if (o.userData.fan) fans.push(o); });
    t.lights.forEach(x => { const cl = map.get(x.l); if (!cl) return; if (x.l.isSpotLight && i === 0) { cl.target = map.get(x.l.target) || cl.target; lights.push({ l: cl, base: x.base, day: x.day, head: true }); } else if (cl.parent) cl.parent.remove(cl); });   // headlights only on the leading cab; saloon lights come from a moving pool
    t.glows.forEach(x => {
      const co = map.get(x.o); if (!co) return;
      if (t.mk.glows.includes(x)) {                                // marker lamps: white at the front, red at the rear
        if (i === 0) { const e = { m: x.m, o: co, d: x.d, n: x.n, head: false }; glows.push(e); markerRefs.glows.push(e); }
        else if (i === FORMATION.length - 1) { const m2 = x.m.clone(); m2.color.copy(C(0xFF2A1F)); co.material = m2; glows.push({ m: m2, o: co, d: 0, n: .8, head: false }); }
        else if (co.parent) co.parent.remove(co);
        return;
      }
      if (x.head) { if (i === 0) glows.push({ m: x.m, o: co, d: x.d, n: x.n, head: true }); else if (co.parent) co.parent.remove(co); return; }
      glows.push({ m: x.m, o: co, d: x.d, n: x.n, head: false });
    });
    t.flash.forEach(x => { const co = map.get(x.o); if (!co) return; if (i === 0) flashRefs.push({ m: x.m, o: co }); else if (co.parent) co.parent.remove(co); });
    if (i === 0) markerRefs.mats.push(...t.mk.mats);
    if (i === FORMATION.length - 1) c.traverse(o => { if (o.isMesh && t.mk.mats.includes(o.material)) { const m2 = new THREE.MeshBasicMaterial({ color: C(0xFF2A1F) }); o.material = m2; lamps.push({ m: m2, on: C(0xFF2A1F), off: LAMP_OFF }); } });
    const dm = new Map();                                          // every coach gets its own number boards
    c.traverse(o => {
      if (!o.isMesh || !o.material || !o.material.map) return; const d = t.decals.find(q => q.tex === o.material.map); if (!d) return;
      let nd = dm.get(d); if (!nd) { const pos = i + 1; nd = mkDecal(d.cv.width, d.cv.height, (c2, w, h) => { const sp = state.pos, st = state.type, sv = state.variant; state.pos = pos; state.type = T; state.variant = 'cc'; try { d.draw(c2, w, h); } finally { state.pos = sp; state.type = st; state.variant = sv; } }); dm.set(d, nd); }
      o.material = o.material.clone(); o.material.map = nd.tex;
    });
    consistInfo.push(info);
  });
  redrawDecals();
  poolLights = []; for (let k = 0; k < 5; k++) { const pl = new THREE.PointLight(0xFFEBD0, 0, 16, 1.4); scene.add(pl); poolLights.push(pl); lights.push({ l: pl, base: 1.0, day: .45 }); }
  oheParts.forEach(r => parts.push(r));
  consist.position.x = (state.pos - 1) * PITCH; edgesBuilt = false; main.visible = false; consistSig = ''; updateConsist(0);
}
function updateConsist(dt) {
  if (!consist) return;
  const tx = (state.pos - 1) * PITCH; consist.position.x = dt ? consist.position.x + (tx - consist.position.x) * (1 - Math.exp(-3 * dt)) : tx;
  let sig = '';
  consistInfo.forEach(f => { const full = Math.abs(consist.position.x + f.root.position.x - cam.tgt.x) < 34; f.root.visible = full; f.lod.visible = !full; if (full) sig += f.i + ','; });
  if (sig !== consistSig) { consistSig = sig; picks.length = 0; consistInfo.forEach(f => { if (f.root.visible) f.picks.forEach(m => picks.push(m)); }); ohePicks.forEach(m => picks.push(m)); applyMaterials(); }
  poolLights.forEach((pl, k) => pl.position.set(cam.tgt.x + (k - 2) * 14, 3.1, 0));
}
function destroyConsist() {
  if (!consist) return;
  scene.remove(consist); consist.traverse(o => { if (o.geometry) o.geometry.dispose(); });
  poolLights.forEach(pl => scene.remove(pl)); poolLights = []; consist = null; consistInfo = [];
}

/* ───────────────────────── lights, night scene, run mode ───────────────────────── */
function applyLights() {
  wake();
  const on = state.lights, lead = state.lead;
  M.led.color.copy(on ? LAMP_ON : LAMP_OFF);
  lamps.forEach(x => x.m.color.copy(on ? x.on : x.off));
  const mk = C(lead ? 0xFFFFFF : 0xFF2A1F);
  markerRefs.mats.forEach(m => m.color.copy(on ? mk : LAMP_OFF)); markerRefs.glows.forEach(x => x.m.color.copy(mk));
  lights.forEach(x => { x.l.intensity = on && (lead || !x.head) ? x.base * (state.night ? 1 : x.day) : 0; });
  glows.forEach(x => { const v = on && (lead || !x.head); x.m.opacity = v ? (state.night ? x.n : x.d) : 0; x.o.visible = v; });
  scenGlows.forEach(x => { x.m.opacity = state.night ? x.n : x.d; });
  M.glass.opacity = state.night && on ? .42 : .62;
}
function applyScene() {
  const n = state.night;
  if (hemiL) { hemiL.intensity = n ? .08 : .35; hemiL.color.setHex(n ? 0x6F88C0 : 0xffffff); key.intensity = n ? .2 : 1.5; key.color.setHex(n ? 0x8FA8E0 : 0xffffff); fillL.intensity = n ? .06 : .45; }
  const f = n ? .1 : 1, setEnv = m => { if (m.envMapIntensity === undefined) return; if (m.userData.env0 === undefined) m.userData.env0 = m.envMapIntensity; m.envMapIntensity = m.userData.env0 * f; };
  scene.traverse(o => { if (o.material && !o.isSprite) (Array.isArray(o.material) ? o.material : [o.material]).forEach(setEnv); });
  derived.forEach(setEnv);
  const fogOn = n || state.run, wasFog = !!scene.fog;
  scene.fog = fogOn ? new THREE.Fog(n ? 0x070D18 : 0xDDE5F0, 150, 700) : null;
  if (groundMesh) { groundMesh.visible = fogOn; groundMesh.material.color.copy(C(n ? 0x0A0E14 : 0xA3AAA0)); }
  applyLights();
}
function setDark(v) {
  state.dark = v; $('tTheme').checked = v; document.body.classList.toggle('dark', v);
  derived.forEach((m, k) => { if (k.endsWith('bp')) m.color.copy(C(v ? 0x17325E : 0xEAF0FA)); }); applyMaterials();
}
function setScene(night) {
  if (night === state.night) return;
  state.night = night; document.body.classList.toggle('night', night);
  if (night) { state.darkBefore = state.dark; setDark(true); } else setDark(state.darkBefore);
  document.querySelectorAll('#scene button').forEach(b => b.classList.toggle('on', (b.dataset.sc === 'night') === night));
  applyScene();
}
function setRun(on) {
  if (on === state.run || state.building) return;
  const label = () => { $('btnRun').innerHTML = state.run ? '&#9632; Stop train' : '&#9654; Run train (assembled view)'; };
  if (on) {
    if (state.ga) $('btnGA').click();
    state.building = true; $('btnRun').disabled = true; $('btnRun').textContent = `Building the ${FORMATION.length}-car train…`;
    setTimeout(() => {
      try {
        state.exBefore = state.target; state.simBefore = state.sim; state.run = true; buildConsist();
        document.body.classList.add('running'); $('btnRun').classList.add('on'); state.sim = true; $('tSim').checked = true;
        preset('assembled'); applyScene(); applyMaterials(); renderParts($('q').value || ''); select(state.sel);
      } catch (e) { console.error(e); state.run = false; destroyConsist(); coachGroup.visible = true; setCoach(state.type, state.pos); }
      state.building = false; $('btnRun').disabled = false; label();
    }, 40);
  } else {
    state.run = false; state.sim = $('tSim').checked = !!state.simBefore; destroyConsist(); document.body.classList.remove('running'); $('btnRun').classList.remove('on'); label();
    coachGroup.visible = true; coachGroup.position.y = 0; coachGroup.rotation.z = 0;
    setCoach(state.type, state.pos); setExplode(state.exBefore); applyScene();
  }
}
function toggleSide() { const c = document.body.classList.toggle('noside'); $('sideToggle').setAttribute('aria-label', c ? 'Show information panel' : 'Hide information panel'); }

/* ───────────────────────── orbit controls ───────────────────────── */
function attachOrbit(canvas, c, onHover, onClick) {
  let drag = false, pan = false, moved = 0, lx = 0, ly = 0;
  canvas.addEventListener('pointerdown', e => { drag = true; pan = e.shiftKey || e.button === 2; moved = 0; lx = e.clientX; ly = e.clientY; canvas.setPointerCapture(e.pointerId); });
  canvas.addEventListener('contextmenu', e => e.preventDefault());
  canvas.addEventListener('pointerup', e => { drag = false; if (moved < 4 && onClick) onClick(e); });
  canvas.addEventListener('pointermove', e => {
    if (drag) {
      const dx = e.clientX - lx, dy = e.clientY - ly; lx = e.clientX; ly = e.clientY; moved += Math.abs(dx) + Math.abs(dy);
      if (pan) { const k = c.tDist * 0.0017; c.tTgt.x -= Math.cos(c.yaw) * dx * k; c.tTgt.z += Math.sin(c.yaw) * dx * k; c.tTgt.y += dy * k; }
      else { c.tYaw -= dx * 0.006; c.tPitch = Math.max(-1.4, Math.min(1.5, c.tPitch + dy * 0.006)); }
    } else if (onHover) onHover(e);
  });
  canvas.addEventListener('wheel', e => { e.preventDefault(); c.tDist = Math.max(3, Math.min(state.run && c === cam ? 320 : 70, c.tDist * (e.deltaY > 0 ? 1.1 : 0.9))); }, { passive: false });
}
function stepCam(c, k) {
  c.yaw += (c.tYaw - c.yaw) * k; c.pitch += (c.tPitch - c.pitch) * k; c.dist += (c.tDist - c.dist) * k; c.tgt.lerp(c.tTgt, k);
}
function placeCam(camera, c) {
  camera.position.set(c.tgt.x + c.dist * Math.cos(c.pitch) * Math.sin(c.yaw), c.tgt.y + c.dist * Math.sin(c.pitch), c.tgt.z + c.dist * Math.cos(c.pitch) * Math.cos(c.yaw));
  camera.lookAt(c.tgt);
}

/* ───────────────────────── picking ───────────────────────── */
const ray = new THREE.Raycaster(), ndc = new THREE.Vector2();
let pendingHover = null;
function pickAt(e) {
  const r = $('gl').getBoundingClientRect();
  ndc.set(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1);
  ray.setFromCamera(ndc, camera);
  const hit = ray.intersectObjects(picks.filter(m => { let o = m; while (o) { if (!o.visible) return false; o = o.parent; } return true; }), false);
  const top = window.__vbOnTop && hit.find(h => window.__vbOnTop(h.object)); if (top) return top.object.userData.comp;   // NIDAAN: a fault/suspect part drawn on top is picked first
  for (const h of hit) { const mat = h.object.material; if (mat && mat.transparent && mat.opacity < 0.2) continue; return h.object.userData.comp; }
  return null;
}
function onHover(e) { pendingHover = e; }
function onClick(e) { const id = pickAt(e); if (id && window.__vbOnClick) window.__vbOnClick(id);   // NIDAAN: case card + vb:partSelected
  if (!id) { if (state.sel) deselect(); } else if (id === state.sel) deselect(); else select(id, true); }   // click empty space or the selected part again to clear
function processHover() {
  if (!pendingHover) return; const e = pendingHover; pendingHover = null;
  const id = pickAt(e), tip = $('tip'), r = $('stage').getBoundingClientRect();
  if (id !== state.hov) { state.hov = id; applyMaterials(); }
  if (id) { const c = COMP_MAP[id]; tip.querySelector('.tc').textContent = c.code + ' · ' + c.qty; tip.querySelector('.tn').textContent = c.name; tip.style.opacity = 1; tip.style.left = Math.min(r.width - 300, e.clientX - r.left + 16) + 'px'; tip.style.top = Math.max(8, e.clientY - r.top - 12) + 'px'; $('gl').style.cursor = 'pointer'; }
  else { tip.style.opacity = 0; $('gl').style.cursor = 'grab'; }
}

/* ───────────────────────── side panels ───────────────────────── */
const esc = s => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;');
function deselect() { select(null, false); }
function select(id, scrollTab) {
  if (id === null) {
    state.sel = null;
    $('tab-inspect').innerHTML = `<div class="hd"><span class="tag">NOTHING SELECTED</span><div class="ttl">Click a part to explain it</div><div class="lyl">Click a part in the 3D view, a callout, or the Parts tab. Esc, or a click on empty space, clears the selection.</div></div>`;
    document.querySelectorAll('.pr').forEach(r => r.classList.remove('sel')); applyMaterials(); if (scrollTab) tab('inspect'); return;
  }
  if (!COMP_MAP[id] || (!state.run && !onCoach(id, state.type))) id = DEFAULT_SEL[state.type];
  state.sel = id; const c = COMP_MAP[id], L = LAYERS[c.layer - 1], qty = (QTY_BY[id] && QTY_BY[id][state.type]) || c.qty, oc = ON_COACH[id] && ON_COACH[id][state.type];
  $('tab-inspect').innerHTML = `
    <div class="hd" style="border-left-color:${L.color}"><button class="desel" id="btnDesel" title="Clear the selection (Esc)">Deselect &#10005;</button><span class="tag">${c.code}</span><span class="conf ${c.conf}" title="${CONF[c.conf].title}">${CONF[c.conf].label}</span>
    <div class="ttl">${esc(c.name)}</div><div class="lyl">Layer ${c.layer} · ${L.name} · qty ${esc(qty)} · on ${state.type} ${coachLabel(state.pos)}</div></div>
    <h4>What it is</h4><p class="t">${esc(c.desc)}</p>
    <h4>How it works</h4><p class="t">${esc(c.how)}</p>
    ${oc ? `<div class="note" style="margin:0 0 8px;background:var(--blue-pale);border-left-color:var(--blue)"><b style="color:var(--blue)">On this coach (${state.type}).</b> ${esc(oc)}</div>` : ''}
    <h4>Key data</h4><div class="kv">${c.kv.map(k => `<div><b>${esc(k[0])}</b><span>${esc(k[1])}</span></div>`).join('')}</div>
    <h4>Sub-components</h4><ul class="pl">${c.parts.map(p => `<li>${esc(p)}</li>`).join('')}</ul>
    ${c.note ? `<div class="note"><b>Depot field note.</b> ${esc(c.note)}</div>` : ''}`;
  $('btnDesel').onclick = deselect;
  if (window.__vbOnInspect) window.__vbOnInspect(c.code, c.name);   // NIDAAN: library references (part-panel.js)
  document.querySelectorAll('.pr').forEach(r => r.classList.toggle('sel', r.dataset.id === id));
  if (!state.vis[c.layer]) { state.vis[c.layer] = true; renderLayers(); }
  applyMaterials(); if (scrollTab) tab('inspect');
}
function tab(name) {
  document.querySelectorAll('.tabs button').forEach(b => b.classList.toggle('on', b.dataset.tab === name));
  document.querySelectorAll('.pane').forEach(p => p.classList.toggle('on', p.id === 'tab-' + name));
}
function renderParts(q = '') {
  q = q.toLowerCase(); let h = '';
  LAYERS.forEach(L => {
    const it = COMPONENTS.filter(c => c.layer === L.id && onCoach(c.id, state.type) && (!q || (c.name + c.code + c.desc + c.parts.join(' ')).toLowerCase().includes(q)));
    if (!it.length) return; h += `<div class="gh" style="color:${L.color}">Layer ${L.id} · ${L.name}</div>`;
    it.forEach(c => h += `<div class="pr${c.id === state.sel ? ' sel' : ''}" data-id="${c.id}"><em>${c.code}</em><span>${esc(c.name)}</span><u>${c.conf}</u></div>`);
  });
  $('pcount').textContent = COMPONENTS.filter(c => onCoach(c.id, state.type)).length + ' parts explained on this coach (' + COMPONENTS.length + ' in the whole train)';
  $('partlist').innerHTML = h || '<p class="t">No part matches.</p>';
  document.querySelectorAll('.pr').forEach(r => r.addEventListener('click', () => select(r.dataset.id, true)));
}
const tbl = (head, rows) => `<table class="st"><thead><tr>${head.map(h => `<th>${h}</th>`).join('')}</tr></thead><tbody>${rows.map(r => `<tr>${r.map(c => `<td>${esc(c)}</td>`).join('')}</tr>`).join('')}</tbody></table>`;
function renderStatic() {
  const T = SPEC_TABLES;
  $('tab-specs').innerHTML = `<div class="hd"><span class="tag">REFERENCE</span><div class="ttl">Train 18 reference data</div><div class="lyl">All values in this tab are copied from the two presentations.</div></div>
    <h4>Trainset</h4>${tbl(['Item', 'Value'], T.train)}
    <h4>Measured fleet figures</h4>${tbl(['Attribute', 'Rake 1', 'Rake 2'], T.fleet)}
    <h4>Emergency and service stopping distance</h4>${tbl(['Speed', 'Service ED+EP', 'Service, auto-brake handle', 'Emergency'], T.ebd)}
    <h4>Equipment by coach type</h4>${tbl(['Coach', 'Equipment'], T.equip)}
    <h4>Coach variants per rake</h4>${tbl(['Type', 'Qty', 'Seats', 'Difference'], T.variants)}
    <h4>Changes required in new rakes</h4><ul class="pl">${T.newRakes.map(x => `<li>${esc(x)}</li>`).join('')}</ul>
    <h4>TCMS communication network</h4><ul class="pl"><li>ECN (Ethernet Consist Network): inside a Basic Unit</li><li>ETB (Ethernet Train Backbone): between Basic Units, in TC1 and MC2</li><li>Train line signal: loop from front DTC to rear DTC and back</li><li>Frequency Generator Unit: if the train line fails, Vmax drops to 100 km/h (rescue drive)</li><li>CAN: if both fail, Vmax drops to 60 km/h</li></ul>`;
  const mx = Math.max(...T.warranty.map(w => w[1]));
  const notes = COMPONENTS.filter(c => c.note);
  $('tab-field').innerHTML = `<div class="hd" style="border-left-color:#B45309"><span class="tag">SSB DEPOT</span><div class="ttl">What went wrong in service, and what was changed</div><div class="lyl">Rake 1 since 17.02.2019, Rake 2 since 05.10.2019; over 15 lakh km; 1 line failure in 15 lakh km attributable to the train.</div></div>
    <h4>Line failures</h4><ul class="pl"><li>2 × surge-arrester insulator flashed over (OHE voltage surge)</li><li>1 × primary spring failure</li><li>1 × air pipes broken by ballast hit</li></ul>
    <h4>Warranty complaints by item</h4>${T.warranty.map(w => `<div class="bar"><span>${w[0]}</span><i style="width:${w[1] / mx * 100}%"></i><b>${w[1]}</b></div>`).join('')}
    <h4>Per-part notes</h4>${notes.map(c => `<div class="note" style="margin-top:6px"><b>${esc(c.name)}.</b> ${esc(c.note)}</div>`).join('')}`;
  $('tab-src').innerHTML = `<div class="hd"><span class="tag">PROVENANCE</span><div class="ttl">Where each fact comes from</div></div>
    <p class="t"><span class="conf S">Source</span> stated in the two reference presentations below. <span class="conf D">Drawing</span> read from the GA drawings inside them. <span class="conf G">General</span> from public supplier information or engineering convention; not in either PDF.</p>
    <h4>Documents</h4><ul class="pl">${SOURCES.map(s => `<li>${s.u ? `<a href="${s.u}" target="_blank" rel="noopener">${esc(s.t)}</a>` : esc(s.t)}</li>`).join('')}</ul>
    <div class="note"><b>For maintenance work</b> use the manuals, schedules and RDSO letters in the Maintenance Assistant library: they give the values and the steps. This model explains where things are and how they work.</div>
    <h4>Limits of this model</h4><ul class="pl"><li>Underframe equipment is placed from ICF’s layouts in the V2 maintenance manual, Volume II (pp. 28–32), and checked against an 8-car Medha and Knorr-Bremse rake at the depot (24 Dec 2026). Other makes and batches differ. Sizes across the coach are approximate.</li><li>Doors, windows, seats, pantry, electrical panel, toilets, AC units and the pantograph pocket are placed from the same layouts. Two things are approximate: the order of the VCB, voltage transformer, surge arrester and isolator inside the pocket, and the length between a DTC’s cab and its front door, which is closed up because the model’s nose is shorter than the real one.</li><li>These are not on the layouts or not yet confirmed, so their places are approximate: line reactor, 415 V changeover box, battery charger, battery disconnector (BD), DC link earthing switch box, the middle pneumatic panel of the MC, and the brake skid of the TC.</li><li>The presentations do not give kVA, DC-link voltage, motor kW, bearing type or brake-chopper resistance, so none are shown as facts. Public figures for motor power range from 210 to 252 kW.</li><li>Bogie parts are modelled to be plausible and in proportion; the bogie slide photographs show the real arrangement.</li><li>The cab nose is modelled from photographs of the train (short blunt fibre-reinforced-plastic nose, wide windscreen, blue cheek swoosh) and public reports; the PDFs give no drawings of the cab end, so its exact curves and length are approximate. The pantograph design, lights and cab desk are likewise general.</li><li>Coach numbers, the zone code, the train number and the destination board are illustrative and editable; the PDFs do not give real coach numbers.</li></ul>`;
}
function renderLayers() {
  $('layers').innerHTML = '';
  LAYERS.forEach(L => {
    const d = document.createElement('div'); d.className = 'ly' + (!state.vis[L.id] ? ' off' : '') + (state.iso === L.id ? ' iso' : '');
    d.innerHTML = `<i style="background:${L.color}"></i><span>${L.id}. ${L.name}</span><button data-iso="1">ISO</button>`;
    d.addEventListener('click', e => {
      if (e.target.dataset.iso) { if (state.iso === L.id) { state.iso = null; LAYERS.forEach(x => state.vis[x.id] = true); } else { state.iso = L.id; LAYERS.forEach(x => state.vis[x.id] = x.id === L.id); } }
      else { state.iso = null; state.vis[L.id] = !state.vis[L.id]; }
      renderLayers();
    });
    $('layers').appendChild(d);
  });
}

/* ───────────────────────── camera presets ───────────────────────── */
const DEFAULT_SEL = { DTC: 'nose', MC: 'ltc', TC: 'pantograph', NDTC: 'seats' };
function preset(p) {
  state.preset = p; const DX = state.type === 'DTC' ? 1.2 : 0;
  const set = (yaw, pitch, dist, x, y, z, e, layers, cut) => {
    if (state.run) { e = 0; layers = null; cut = false; }           // while the train runs the view stays fully assembled
    Object.assign(cam, { tYaw: yaw, tPitch: pitch, tDist: dist }); cam.tTgt.set(x, y, z); setExplode(e); state.iso = null;
    LAYERS.forEach(L => state.vis[L.id] = layers ? layers.includes(L.id) : true);
    state.cut = !!cut; renderLayers();
  };
  if (p === 'iso') set(-0.62, 0.28, state.type === 'DTC' ? 54 : 50, -2.2 + DX, 2.2, 0, 0.8);
  if (p === 'assembled') set(-0.62, 0.2, state.type === 'DTC' ? 46 : 38, -1.8 + DX, 2.0, 0, 0);
  if (p === 'side') set(0, 0.03, state.type === 'DTC' ? 56 : 52, -2.2 + DX, 2.2, 0, 0.8);
  if (p === 'under') set(-0.5, -0.25, 24, -1.8, 0.3, 0, 0.35);
  if (p === 'bogie') set(-0.7, 0.3, 13, -8.6, -0.4, 0, 0.55);
  if (p === 'interior') { set(-1.0, 0.55, 17, -1.0, 2.0, 0, 0, [3], true); if (!state.run) { state.iso = 3; renderLayers(); } }
  if (p === 'nose') set(1.0, 0.1, 15, 9.0, 2.0, 2.2, 0);
  if (p === 'roof') set(-0.6, 0.42, state.type === 'TC' ? 15 : 24, state.type === 'TC' ? -8.4 : 1.0, 4.3, state.type === 'TC' ? 1.0 : 0, 0);
  if (p === 'plan') set(0, 1.5, 36, -1.5 + DX, 1.5, 0, 0.3);
  document.querySelectorAll('#cams button').forEach(b => b.classList.toggle('on', b.dataset.cam === p));
}
function setExplode(e) { state.target = e; $('explode').value = Math.round(e * 100); $('exv').textContent = Math.round(e * 100) + '%'; }

/* ───────────────────────── 2D GA drawing ───────────────────────── */
const EQ_GA = {   // NIDAAN: same places as the 3D underframe (V2 manual, Vol II, pp. 28-32)
  MC: [[-5.42, .7, 'Reservoirs', 24], [-4.72, .5, 'End panel', 0], [-3.35, 1.83, 'Converter, unit 1', 12], [-1.55, 1.1, 'Air reservoirs', 0], [0, .75, 'Water tank 1,100 L', 12], [1.4, .56, 'Brake resistor', 0], [3.35, 1.83, 'Converter', 12], [4.73, .5, 'End panel', 0]],
  TC: [[-4.72, .5, 'End panel', 0], [-3.03, 1.65, 'Main transformer', 12], [-1.62, .95, 'Oil cooler', 0], [1.09, 3.08, 'Auxiliary converter', 12], [3.38, .75, 'Water tank', 0], [4.14, .4, 'Reservoir', 12], [4.75, .5, 'End panel', 24]],
  DTC: [[-5.42, .7, 'Reservoirs', 24], [-4.55, .5, 'End panel', 0], [-3.55, .64, 'Main reservoir', 12], [-1.7, 2.4, 'Compressor + brake skid', 24], [.75, 1.73, 'Battery box', 12], [2.42, .75, 'Water tank', 0], [3.5, .9, 'Charger', 12], [4.76, .5, 'End panel', 0]],
  NDTC: [[-4.7, .5, 'End panel', 0], [-3.72, .7, '415 V contactor', 12], [-2.9, .75, 'Water tank', 24], [-1.2, 1.9, 'Brake skid', 0], [.95, 1.5, 'Battery box', 12], [2.48, 1.24, 'Compressor + dryer', 0], [3.5, .6, 'Main reservoir', 12], [4.7, .5, 'End panel', 24]]
};
function drawGA() {
  const cv = $('ga'), dpr = Math.min(devicePixelRatio || 1, 2), r = cv.parentElement.getBoundingClientRect();
  const w = Math.floor(r.width), h = Math.floor(r.height); if (cv.width !== w * dpr) { cv.width = w * dpr; cv.height = h * dpr; }
  const c = cv.getContext('2d'); c.setTransform(dpr, 0, 0, dpr, 0, 0);
  const T = state.type, isD = T === 'DTC', isT = T === 'TC', cs = getComputedStyle(document.body), ink = state.dark ? '#7DB6FF' : '#0B2F7A', dim = '#B45309', bg = cs.getPropertyValue('--bg').trim();
  c.fillStyle = bg; c.fillRect(0, 0, w, h);
  c.strokeStyle = state.dark ? 'rgba(125,182,255,.07)' : 'rgba(0,63,165,.06)'; for (let x = 0; x < w; x += 24) { c.beginPath(); c.moveTo(x, 0); c.lineTo(x, h); c.stroke(); } for (let y = 0; y < h; y += 24) { c.beginPath(); c.moveTo(0, y); c.lineTo(w, y); c.stroke(); }
  const span = isD ? 25.3 : 24.0, bw = Math.min(w - 440, 860), x0 = 270 + (w - 300 - bw) / 2, s = bw / span, ox = x0 + .45 * s;
  const rail = h * .42, X = m => ox + (m + 11.55) * s, XF = isD ? NOSE.x0 : 11.55;
  c.strokeStyle = ink; c.fillStyle = ink; c.lineWidth = 1.6; c.font = '600 12px JetBrains Mono, monospace';
  const fit = w - x0 - 16;   // NIDAAN: keep text inside the stage
  c.fillText('GENERAL ARRANGEMENT (schematic)', x0, 104, fit);
  c.font = '500 11px ' + MONO; c.fillText(coachLabel(state.pos) + ' ' + T + ' · ' + COACH_TYPES[T].name + (T === 'DTC' ? ', 44 seats' : (state.variant === 'cc' ? ', 78 seats' : ', 52 seats exec.')), x0, 122, fit);
  c.font = '600 12px ' + MONO;
  c.beginPath(); c.moveTo(x0 - 20, rail); c.lineTo(x0 + bw + 20, rail); c.stroke();
  const yy = m => rail - m * s;
  // side elevation outline
  const AT = PLACE[T], [h0, h1] = AT.high;                   // NIDAAN: same places as the 3D coach
  c.beginPath(); c.moveTo(X(-11.55), yy(1.0)); [[-11.55, isT ? 3.7 : 3.8], ...(isT ? [[POCKET, 3.7], [POCKET, 3.8]] : []), [h0, 3.8], [h0, 4.06], [h1, 4.06], [h1, 3.8], [XF, 3.8]].forEach(([x, y]) => c.lineTo(X(x), yy(y)));
  if (isD) { for (let i = 0; i <= 30; i++) { const q = nsec(i / 30); c.lineTo(X(q.x), yy(q.yt)); } for (let i = 30; i >= 0; i--) { const q = nsec(i / 30); c.lineTo(X(q.x), yy(q.yb)); } c.lineTo(X(XF), yy(1.0)); }
  else { c.lineTo(X(11.55), yy(1.0)); }
  c.lineTo(X(-11.55), yy(1.0)); c.stroke();
  if (!isD) { c.strokeRect(X(11.55), yy(3.9), .45 * s, 2.5 * s); }
  c.strokeRect(X(-11.55 - .45), yy(3.9), .45 * s, 2.5 * s);
  if (isD) { c.strokeStyle = ink; c.beginPath(); c.moveTo(X(NOSE.x0 + .3 * NOSE.L), yy(4.1)); c.lineTo(X(NOSE.x0 + .48 * NOSE.L), yy(fYT(.48))); c.stroke(); c.save(); c.font = '600 9.5px Inter, sans-serif'; c.fillStyle = dim; c.fillText('Windscreen', X(NOSE.x0 + .1 * NOSE.L), yy(4.2)); c.fillText('Coupler cover', X(NOSE.x0 + .8 * NOSE.L), rail + 14); c.restore(); }
  if (isT) { c.strokeStyle = dim; c.beginPath(); c.moveTo(X(-8.9), yy(4.2)); c.lineTo(X(-7.65), yy(4.7)); c.lineTo(X(-9.0), yy(5.15)); c.moveTo(X(-9.6), yy(5.15)); c.lineTo(X(-8.4), yy(5.15)); c.stroke(); c.strokeStyle = ink; c.beginPath(); c.arc(X(-10.7), yy(4.2), .22 * s, 0, TAU); c.stroke(); c.save(); c.font = '600 9.5px Inter, sans-serif'; c.fillStyle = dim; c.textAlign = 'center'; c.fillText('VCB', X(-10.8), yy(4.65)); c.textAlign = 'left'; c.fillText('Pantograph', X(-7.4), yy(4.75)); c.restore(); }
  c.strokeStyle = ink; AT.ac.concat(isD ? [[7.3, 8.15]] : []).forEach(([a, b]) => c.strokeRect(X(Math.min(a, b)), yy(4.08), Math.abs(b - a) * s, .26 * s));
  c.save(); c.font = '600 9.5px Inter, sans-serif'; c.fillStyle = dim; c.textAlign = 'center'; AT.ac.forEach(([a, b]) => c.fillText('AC unit', X((a + b) / 2), yy(4.2))); c.restore();
  for (let i = 0; i < AT.bays; i++) c.strokeRect(X(-7.61 + i * 1.96), yy(2.95), 1.5 * s, .9 * s);
  AT.small.forEach(x => c.strokeRect(X(x - .3), yy(2.95), .6 * s, .9 * s));
  AT.door.forEach(x => { c.strokeRect(X(x - .5), yy(3.34), 1.01 * s, 2.02 * s); c.strokeRect(X(x - .19), yy(3.0), .38 * s, .76 * s); });
  if (isD) c.strokeRect(X(6.8), yy(3.34), 1.0 * s, 2.0 * s);
  [-7.45, 7.45].forEach(bx => { c.strokeRect(X(bx - 1.75), yy(.98), 3.5 * s, .36 * s);[-1.35, 1.35].forEach(a => { c.beginPath(); c.arc(X(bx + a), rail - .476 * s, .476 * s, 0, TAU); c.stroke(); }); });
  const box = (x, wd, lbl, y) => { c.strokeRect(X(x - wd / 2), yy(.95), wd * s, .55 * s); c.save(); c.font = '600 9.5px Inter, sans-serif'; c.textAlign = 'center'; c.fillStyle = dim; c.fillText(lbl, X(x), rail + 30 + (y || 0)); c.restore(); };
  EQ_GA[T].forEach(e => box(e[0], e[1], e[2], e[3]));
  c.strokeStyle = dim; c.fillStyle = dim; c.lineWidth = 1; c.font = '600 10px JetBrains Mono, monospace'; c.textAlign = 'center';
  const dm = (xa, xb, y, t) => { c.beginPath(); c.moveTo(X(xa), y); c.lineTo(X(xb), y); c.stroke(); c.fillText(t, X((xa + xb) / 2), y - 4); };
  dm(-11.55 - .45, isD ? NOSE.x0 + NOSE.L : 12, rail + 80, isD ? 'about ' + String(Math.round((NOSE.x0 + NOSE.L + 12) * 10) * 100).replace(/\B(?=(\d{3})+(?!\d))/g, ',') + ' mm over nose (model approximation)' : '24,000 mm over gangway shrouds'); dm(-11.55, isD ? 11.55 : 11.55, rail + 98, '23,100 mm body (standard coach)'); dm(-7.45, 7.45, rail + 116, '14,900 mm bogie centres');
  const along = (x, y, lines) => { c.save(); c.translate(x, y); c.rotate(-Math.PI / 2); c.textAlign = 'center'; lines.forEach((t, i) => c.fillText(t, 0, i * 12)); c.restore(); };   // NIDAAN: vertical, beside the dimension
  along(X(isD ? NOSE.x0 + NOSE.L : 12) + (isD ? 26 : 16), (yy(0) + yy(4.1)) / 2, isT ? ['4,128 mm (roof)', 'pantograph pocket lower'] : ['4,128 mm (roof)']); c.textAlign = 'left';
  c.strokeStyle = ink; c.fillStyle = ink; c.lineWidth = 1.6;
  // plan view
  const py = h * .74, ph = 3.24 * s * .62, sy = ph / 3.24, zc = py + ph / 2;
  c.beginPath(); c.moveTo(X(-11.55), py); c.lineTo(X(XF), py);
  if (isD) { for (let i = 1; i <= 24; i++) { const q = nsec(i / 24); c.lineTo(X(q.x), zc - q.hw * sy); } for (let i = 24; i >= 0; i--) { const q = nsec(i / 24); c.lineTo(X(q.x), zc + q.hw * sy); } } else c.lineTo(X(XF), py + ph);
  c.lineTo(X(-11.55), py + ph); c.closePath(); c.stroke();
  // NIDAAN: seen from above, with the side drawn in the elevation (+z) at the bottom
  const rm = (a, b, z0, z1, t) => { c.strokeRect(X(a), zc + z0 * sy, (b - a) * s, (z1 - z0) * sy); if (t) c.fillText(t, X((a + b) / 2), zc + (z0 + z1) / 2 * sy + 3, (b - a) * s - 4); };
  c.font = '600 9px JetBrains Mono, monospace'; c.textAlign = 'center';
  AT.wall.forEach(x => rm(x - .08, x + .08, -1.62, 1.62));
  c.lineWidth = 3; AT.door.forEach(x => [-1.62, 1.62].forEach(z => { c.beginPath(); c.moveTo(X(x - .5), zc + z * sy); c.lineTo(X(x + .5), zc + z * sy); c.stroke(); })); c.lineWidth = 1.2;
  if (isD) { rm(4.62, 5.9, .47, 1.55, 'PANTRY'); rm(5.92, 6.76, .47, 1.55, 'TCAS'); rm(5.92, 6.76, -1.55, -.47, 'CRW'); rm(-10.02, -7.9, -1.55, -.05, 'PRM TOILET'); c.beginPath(); c.moveTo(X(6.8), py); c.lineTo(X(6.8), py + ph); c.stroke(); c.fillText('CAB', X(9.0), zc + 3); c.strokeRect(X(9.8), zc - .8 * sy, .9 * s, 1.6 * sy); }
  else { rm(-10.02, -7.76, -1.55, -.5, 'PANTRY'); rm(-10.02, -8.42, .7, 1.55, 'EL. PANEL'); rm(-8.42, -7.76, .7, 1.55); rm(8.32, 10.02, -1.55, -.55, 'TOILET'); rm(8.32, 10.02, .55, 1.55, 'TOILET'); }
  c.textAlign = 'left';
  const sq = (x, z) => c.strokeRect(X(x - .25), zc + (z - .22) * sy, .5 * s, .44 * sy), Z3 = [1.24, .79, .34], line = (x, n) => Z3.slice(0, n).concat([-.62, -1.07]).forEach(z => sq(x, z));
  if (isD) [-6.65, -5.68, -4.71, -3.74, -2.78, -1.15, -.2, .77, 1.75, 2.72].forEach((x, i) => line(x, [0, 1, 3, 3, 3, 3, 3, 3, 3, 2][i]));
  else if (state.variant === 'cc') for (let i = 0; i < 8; i++) { line(-6.92 + i * .94, i ? 3 : 2); line(1.08 + i * .94, i === 7 ? 2 : 3); }
  else for (let i = 0; i < 13; i++) [-1.1, -.55, .55, 1.1].forEach(z => sq(-6.85 + i * 1.18, z));
  c.fillStyle = dim; along(X(isD ? 12.6 : 12) + 16, py + ph / 2, ['3,240 mm']);
}

/* ───────────────────────── callout pins ───────────────────────── */
const PINS = {
  DTC: [['nose', 'Streamlined cab nose', 'r'], ['lavatory', 'PRM toilet', 'l'], ['windscreen', 'Cab windscreen', 'r'], ['headlight', 'LED headlight', 'r'], ['front_coupler', 'Front coupler + cover', 'r'], ['rmpu', 'Roof-mounted AC units (2)', 'r'], ['doors', 'Plug door', 'l'], ['gangway', 'Sealed gangway', 'l'], ['seats', 'Seating, 44', 'l'], ['cab_desk', 'Driver desk + displays', 'r'], ['compressor', 'Oil-free compressor', 'l'], ['ep_panel', 'Brake skid and end panels', 'l'], ['battery', 'Battery box', 'l'], ['charger', 'Battery charger', 'r'], ['airspring', 'Secondary air springs', 'r'], ['wheelset', 'Wheelsets + discs', 'l']],
  MC: [['rmpu', 'Roof-mounted AC units (2)', 'r'], ['windows', 'Continuous flush windows', 'l'], ['doors', 'Plug doors + sliding step', 'r'], ['gangway', 'Sealed gangway + fairing', 'r'], ['seats', 'Seating', 'l'], ['ceiling', 'Ceiling duct + diffuser', 'l'], ['ltc', 'Line & traction converters', 'l'], ['bcr', 'Brake chopper resistor', 'r'], ['water_tank', 'Fresh-water tank 1,100 L', 'r'], ['motor', 'Frame-suspended motors', 'l'], ['airspring', 'Secondary air springs', 'r'], ['wheelset', 'Wheelsets + discs', 'l'], ['coupler', 'Semi-permanent coupler', 'r']],
  TC: [['pantograph', 'Pantograph', 'r'], ['vcb', 'Vacuum circuit breaker', 'r'], ['surge_arrester', 'Surge arrester', 'l'], ['low_roof', 'Low-roof pocket + sleek duct', 'l'], ['rmpu', 'Roof-mounted AC units (2)', 'r'], ['windows', 'Continuous flush windows', 'l'], ['doors', 'Plug doors', 'r'], ['seats', 'Seating', 'l'], ['transformer', 'Main transformer', 'l'], ['acu', 'Auxiliary converter', 'r'], ['reservoir', 'Air reservoirs', 'r'], ['airspring', 'Secondary air springs', 'r'], ['wheelset', 'Wheelsets + discs', 'l']],
  NDTC: [['rmpu', 'Roof-mounted AC units (2)', 'r'], ['windows', 'Continuous flush windows', 'l'], ['doors', 'Plug doors', 'r'], ['gangway', 'Sealed gangway', 'r'], ['seats', 'Seating', 'l'], ['ceiling', 'Ceiling duct + diffuser', 'l'], ['cc415', '415 V changeover contactor', 'l'], ['compressor', 'Oil-free compressor', 'l'], ['battery', 'Battery box', 'r'], ['water_tank', 'Fresh-water tank', 'r'], ['livery', 'Coach ID + brand plates', 'l'], ['airspring', 'Secondary air springs', 'r'], ['wheelset', 'Wheelsets + discs', 'l'], ['coupler', 'Semi-permanent coupler', 'r']]
};
const tmp = new V3();
function drawCallouts(w, h) {
  const cv = $('callouts'), dpr = Math.min(devicePixelRatio || 1, 2);
  if (cv.width !== w * dpr) { cv.width = w * dpr; cv.height = h * dpr; }
  const c = cv.getContext('2d'); c.setTransform(dpr, 0, 0, dpr, 0, 0); c.clearRect(0, 0, w, h);
  if (!state.labels || state.ga || (state.run && cam.dist > 90)) return;
  const L = [], R = [];
  const put = (id, label, tone) => {   // tmp holds the point in the scene
    tmp.project(camera); if (tmp.z > 1) return;
    const it = { id, label, tone, sx: (tmp.x * .5 + .5) * w, sy: (-tmp.y * .5 + .5) * h };
    (it.sx < w / 2 ? L : R).push(it);
  };
  if (state.callouts) state.callouts().forEach(c => { tmp.copy(c.at); put(c.id, c.label, c.tone); });   // NIDAAN: a case step or scene names only its own parts
  else PINS[state.type].forEach(([id, label, side]) => {
    const pt = parts.find(p => p.id === id && p.g.visible && state.vis[p.layer] && (p.coach === undefined || p.coach === state.pos - 1)); if (!pt) return;
    tmp.copy(pt.center).addScaledVector(pt.vec, state.explode); if (pt.coach !== undefined && consist) tmp.x += consist.position.x; if (pt.bogieRoot) { /* center already includes root offset */ }
    put(id, label);
  });
  if (!state.guides) return;                             // guide lines off: hide the labels too
  c.font = '600 11px ' + DISP;
  const x0 = document.body.classList.contains('noside') ? 14 : 258;   // NIDAAN: no room kept for a panel that is hidden
  const beside = (it, left) => {   // NIDAAN: in a small view a step's label would sit on its own part: move it above, or below at the top
    if (!state.callouts) return it.sy;
    const tw = c.measureText(it.label).width, bx = left ? x0 : w - tw - 30;
    return it.sx > bx - 10 && it.sx < bx + tw + 24 ? it.sy + (it.sy > 70 ? -38 : 38) : it.sy;
  };
  const lay = (a, left) => { a.sort((p, q) => p.sy - q.sy); let cur = 24; a.forEach(it => { it.ly = Math.max(cur, Math.min(h - 70, beside(it, left))); cur = it.ly + 24; }); };
  lay(L, true); lay(R, false);
  const col = (a, left) => a.forEach(it => {
    const act = !!it.tone || it.id === state.sel || it.id === state.hov, HOT = it.tone || '#FF6A00', tw = c.measureText(it.label).width, bx = left ? x0 : w - tw - 30, ex = left ? bx + tw + 14 : bx;
    c.strokeStyle = act ? HOT : (state.dark ? 'rgba(150,180,220,.5)' : 'rgba(11,26,46,.4)'); c.lineWidth = act ? 1.6 : .9;
    c.beginPath(); c.moveTo(it.sx, it.sy); c.lineTo(left ? ex + 6 : ex - 6, it.ly); c.lineTo(left ? ex : ex, it.ly); c.stroke();
    c.fillStyle = act ? HOT : '#1A5FBF'; c.beginPath(); c.arc(it.sx, it.sy, act ? 3.6 : 2.6, 0, TAU); c.fill();
    c.fillStyle = act ? HOT : (state.dark ? 'rgba(16,28,48,.92)' : 'rgba(255,255,255,.92)'); c.strokeStyle = act ? HOT : (state.dark ? '#2C456E' : '#C8D4E8');
    c.beginPath(); c.roundRect ? c.roundRect(bx, it.ly - 10, tw + 14, 20, 3) : c.rect(bx, it.ly - 10, tw + 14, 20); c.fill(); c.stroke();
    c.fillStyle = act ? (HOT === '#F59E0B' ? '#0B1A2E' : '#fff') : (state.dark ? '#E6EEFB' : '#0B1A2E'); c.fillText(it.label, bx + 7, it.ly + 3.6);
  });
  col(L, true); col(R, false);
}

/* ───────────────────────── modals ───────────────────────── */
const lab = { r: null, scene: null, camera: null, cam: mkCam(-0.7, 0.4, 7.5, 0, 0.7, 0), type: null, list: [], spin: [], explode: 0.4, speed: 130, cad: false, pin: null, bull: null, rotor: null, axle: null, ang: 0, ns: false, mode: 'motor', gearList: [] };
function ensureLab() {
  if (lab.r) return;
  lab.r = new THREE.WebGLRenderer({ canvas: $('mgl'), antialias: true, alpha: true }); lab.r.setPixelRatio(Math.min(devicePixelRatio || 1, 2));
  lab.r.outputEncoding = THREE.sRGBEncoding; lab.r.toneMapping = THREE.ACESFilmicToneMapping;
  lab.scene = new THREE.Scene(); lab.camera = new THREE.PerspectiveCamera(32, 1, .1, 100);
  lab.scene.environment = makeEnv(lab.r); addLights(lab.scene, false);
  attachOrbit($('mgl'), lab.cam);
}
function labClear() { for (let i = lab.scene.children.length - 1; i >= 0; i--) { const o = lab.scene.children[i]; if (o.userData.lab) lab.scene.remove(o); } lab.list = []; lab.spin = []; }
function buildLabBogie() {
  labClear(); const root = new THREE.Group(); root.userData.lab = true; lab.scene.add(root);
  const res = buildBogie(root, { cad: lab.cad, noPick: true, trailer: state.type !== 'MC', type: state.type, bogie: 1 }); lab.list = res.comps; lab.spin = res.spin;
}
function createGear(teeth, R, hole, th) {
  const sh = new THREE.Shape(), st = TAU / teeth, rr = R - Math.min(.06, R * .14);
  for (let i = 0; i < teeth; i++) { const a = i * st; const p = [[a, rr], [a + st * .22, rr], [a + st * .34, R], [a + st * .64, R], [a + st * .76, rr]]; p.forEach((q, k) => { const x = Math.cos(q[0]) * q[1], y = Math.sin(q[0]) * q[1]; (i === 0 && k === 0) ? sh.moveTo(x, y) : sh.lineTo(x, y); }); }
  sh.closePath(); const hp = new THREE.Path(); hp.absarc(0, 0, hole, 0, TAU, true); sh.holes.push(hp);
  const g = new THREE.ExtrudeGeometry(sh, { depth: th, bevelEnabled: false }); g.center(); g.rotateY(Math.PI / 2); return g;
}
function buildLabGear() {
  labClear(); lab.gearList = [];
  const add = (geo, col, x, y, z, ev, rot, op) => { const m = new THREE.Mesh(geo, new THREE.MeshStandardMaterial({ color: C(col), metalness: .7, roughness: .38, transparent: !!op, opacity: op || 1 })); m.position.set(x, y, z); if (rot) m.rotation.set(...rot); m.userData.lab = true; lab.scene.add(m); lab.gearList.push({ m, base: m.position.clone(), ev: new V3(...ev) }); return m; };
  add(new THREE.CylinderGeometry(.75, .75, 1.35, 32), 0x2B6A68, -1.45, .35, 0, [-1.2, .1, 0], [0, 0, Math.PI / 2], .55);
  lab.rotor = add(new THREE.CylinderGeometry(.5, .5, .95, 28), 0xC77B30, -.55, .35, 0, [-.35, .05, 0], [0, 0, Math.PI / 2]);
  add(new THREE.CylinderGeometry(.2, .2, .3, 20), 0x5D6670, .32, .35, 0, [.18, .05, 0], [0, 0, Math.PI / 2]);
  lab.pin = add(createGear(19, .2, .07, .32), 0xD6A21E, .85, .35, 0, [.45, .05, 0]);
  lab.bull = add(createGear(98, .98, .2, .32), 0x9AA3AD, .85, .35 - 1.108, 0, [.45, -.3, 0]);
  lab.axle = add(new THREE.CylinderGeometry(.18, .18, 2.0, 20), 0xB04BD0, .85, .35 - 1.108, 0, [.45, -.3, 0], [0, 0, Math.PI / 2]);
  add(new THREE.BoxGeometry(.34, 2.3, 2.2), 0x59626C, 1.55, -.3, 0, [1.2, -.1, 0], null, .35);
}
const openModal = type => {
  ensureLab(); lab.type = type; $('modal').classList.add('open');
  const ctl = $('mctl'), info = $('mi');
  $('mgl').style.display = type === 'ns' ? 'none' : 'block'; $('m2d').style.display = type === 'ns' ? 'block' : 'none';
  if (type === 'bogie') {
    const tr = state.type !== 'MC';
    $('mt').textContent = tr ? 'Trailer bogie lab: same bolsterless frame as the motor bogie, no motors, wheel-mounted discs' : 'Motor bogie lab: bolsterless, frame-suspended motors, wheel-mounted discs';
    ctl.innerHTML = `Explode <input type="range" id="lx" min="0" max="100" value="40" style="width:90px"> Speed <input type="range" id="ls" min="0" max="200" value="130" style="width:90px"><b id="lsv">130 km/h</b><button id="lTop">Top-down plan</button><button id="lIso">3D</button><button id="lCad">CAD colours</button>`;
    lab.explode = .4; lab.speed = 130; lab.cad = false; buildLabBogie(); Object.assign(lab.cam, { tYaw: -.7, tPitch: .4, tDist: 7.5 }); lab.cam.tTgt.set(0, .6, 0);
    info.innerHTML = `<div class="hd"><span class="tag">SLIDES 25–31</span><div class="ttl">Bolsterless bogie with fully suspended traction motors</div></div>
      <p class="t">The Fiat 160 km/h bogie could not be a motor bogie, so ICF developed a new bogie used under both motor and trailer coaches. Disc brakes are mounted on the wheel, not the axle, which frees the axle for the gearbox.</p>
      <h4>Why this layout</h4><ul class="pl"><li>Lower unsprung mass</li><li>Better ride comfort</li><li>Fewer wearing parts</li><li>Greater stability at speed (yaw dampers, rigid rubber items)</li><li>Better curving; speed potential 200 km/h</li></ul>
      ${tr ? '<h4>Trailer version</h4><p class="t">Under a DTC, TC or NDTC the frame, air springs, dampers, axle boxes and wheel discs are the same; the motor and gear positions are simply empty. The presentations say the new bogie was made as one design for both motor and trailer coaches so car body and bogie stay standardised.</p>' : ''}
      <h4>${tr ? 'Where the motors would sit' : 'Diagonal drive'}</h4><p class="t">The motor and gearbox of one axle sit on opposite sides from those of the other axle, so mass is balanced around the bogie centre. Use "Top-down plan" to see it. This arrangement is shown in the bogie CAD slide; part sizes here are proportional, not measured.</p>
      <div class="note"><b>Validation:</b> frame EN 13749:2011, bolted joints VDI 2230:2014, monobloc wheel EN 13979-1, running behaviour EN 14363:2016 (stable to 180 km/h).</div>`;
    $('lx').oninput = e => lab.explode = e.target.value / 100; $('ls').oninput = e => { lab.speed = +e.target.value; $('lsv').textContent = lab.speed + ' km/h'; };
    $('lTop').onclick = () => { Object.assign(lab.cam, { tYaw: 0, tPitch: 1.5, tDist: 6.5 }); lab.explode = 0; $('lx').value = 0; };
    $('lIso').onclick = () => { Object.assign(lab.cam, { tYaw: -.7, tPitch: .4, tDist: 7.5 }); lab.explode = .4; $('lx').value = 40; };
    $('lCad').onclick = e => { lab.cad = !lab.cad; e.target.classList.toggle('on', lab.cad); buildLabBogie(); };
  } else if (type === 'gear') {
    $('mt').textContent = 'Drive cutaway: motor, coupling, 19-tooth pinion and 98-tooth gear (5.158 : 1)';
    ctl.innerHTML = `Explode <input type="range" id="lx" min="0" max="100" value="45" style="width:90px"> Speed <input type="range" id="ls" min="0" max="200" value="130" style="width:100px"><b id="lsv">130 km/h</b><button id="lw">Wheel 952 new</button>`;
    lab.explode = .45; lab.speed = 130; lab.worn = false; buildLabGear(); Object.assign(lab.cam, { tYaw: -.55, tPitch: .28, tDist: 6.2 }); lab.cam.tTgt.set(.2, -.1, 0);
    info.innerHTML = `<div class="hd"><span class="tag">GENERAL</span><div class="ttl">Single-stage reduction</div></div><div class="tele" id="tele"></div>
      <p class="t">The pinion turns about 5.16 times for each turn of the axle gear, so a motor running at several thousand rpm drives a wheel at a few hundred. The tooth counts (19:98) and the 952 / 877 mm wheel diameters are supplier reference data (TSA), not figures in the reference presentations. Teeth here are straight for clarity; the real gears are helical.</p>`;
    $('lx').oninput = e => lab.explode = e.target.value / 100; $('ls').oninput = e => { lab.speed = +e.target.value; $('lsv').textContent = lab.speed + ' km/h'; tele(); };
    $('lw').onclick = e => { lab.worn = !lab.worn; e.target.textContent = lab.worn ? 'Wheel 877 worn' : 'Wheel 952 new'; tele(); }; tele();
  } else {
    $('mt').textContent = 'Power flow and neutral section: what keeps working on 110 V DC';
    ctl.innerHTML = `<button data-pm="motor" class="on">Motoring</button><button data-pm="regen">Regenerating</button><button data-pm="dyn">Chopper braking</button><button id="lNS">Pass neutral section</button>`;
    lab.ns = false; lab.mode = 'motor'; nsInfo();
    ctl.querySelectorAll('[data-pm]').forEach(b => b.onclick = () => { lab.mode = b.dataset.pm; ctl.querySelectorAll('[data-pm]').forEach(x => x.classList.toggle('on', x === b)); });
    $('lNS').onclick = e => { lab.ns = !lab.ns; e.target.classList.toggle('on', lab.ns); nsInfo(); };
  }
};
function tele() {
  const d = lab.worn ? .877 : .952, wr = (lab.speed * 1000 / 60) / (Math.PI * d), mr = wr * 98 / 19;
  $('tele').innerHTML = `<div><small>Wheel</small><b>${Math.round(wr)} rpm</b></div><div><small>Motor</small><b>${Math.round(mr)} rpm</b></div><div><small>Stator freq. (4-pole, no slip)</small><b>${(mr * 2 / 60).toFixed(1)} Hz</b></div><div><small>Ratio</small><b>5.158</b></div>`;
}
function nsInfo() {
  const T = SPEC_TABLES;
  $('mi').innerHTML = `<div class="hd"><span class="tag">SSB SLIDES 46–48</span><div class="ttl">${lab.ns ? 'In the neutral section (no 25 kV)' : '25 kV supply present'}</div></div>
    <p class="t">Each Basic Unit has one pantograph, on the trailer coach. In a neutral section the pantograph is dead, so everything on 415 V / 220 V stops, while the 110 V DC battery bus keeps the train's control and safety systems alive.</p>
    <h4>Stays on (110 V DC)</h4><div>${T.nsOn.map(x => `<span class="pill on">${esc(x)}</span>`).join('')}</div>
    <h4>${lab.ns ? 'Switched off now' : 'Would switch off in a neutral section'}</h4><div>${T.nsOff.map(x => `<span class="pill ${lab.ns ? 'off' : ''}">${esc(x)}</span>`).join('')}</div>
    <div class="note"><b>Passenger effect:</b> phone charging pauses about 20 s and toilet water about 60 s (no overhead tank). The air-conditioning blower keeps running, so passengers do not hear it stop. Next rakes add a 415 V bus.</div>`;
}
function drawNS(c, w, h) {
  const dark = state.dark, ink = dark ? '#E6EEFB' : '#0B1A2E', mut = dark ? '#9DB2D0' : '#3A5270', card = dark ? '#101C30' : '#fff';
  c.clearRect(0, 0, w, h); const ns = lab.ns, m = lab.mode;
  const N = { ohe: [.15, .14, ns ? 'Neutral section' : '25 kV OHE', ns ? 'no supply' : 'single-phase AC', ns ? '#64748B' : '#DC2626'], tc: [.5, .14, 'Trailer coach (TC)', 'Pantograph, VCB, transformer, aux conv.', ns ? '#64748B' : '#EA580C'], dtc: [.85, .14, 'DTC / NDTC', 'Compressor, battery, charger', '#0284C7'],
    mc: [.5, .42, 'Motor coach: line & traction converter', 'Rectifier → DC link → inverter', '#1A5FBF'], bcr: [.17, .62, 'Brake chopper resistor', 'absorbs surplus braking energy', '#B45309'], mot: [.5, .74, 'Four traction motors', 'frame-suspended, 2 per bogie', '#00724D'], bus: [.83, .62, '110 V DC bus', 'control, lights, brakes, doors', '#0F766E'] };
  const P = {}; Object.entries(N).forEach(([k, v]) => P[k] = { x: v[0] * w, y: v[1] * h, t: v[2], s: v[3], c: v[4] });
  const E = [['ohe', 'tc', !ns && m !== 'dyn', m === 'regen', '#DC2626'], ['tc', 'mc', !ns && m !== 'dyn', m === 'regen', '#EA580C'], ['mc', 'mot', !ns, m !== 'motor', '#00724D'], ['mc', 'bcr', m === 'dyn' || (ns && m !== 'motor'), false, '#B45309'], ['dtc', 'bus', true, false, '#0F766E'], ['bus', 'mc', true, false, '#0F766E']];
  const t0 = (state.t * .5) % 1;
  E.forEach(([a, b, on, rev, col]) => {
    let A = P[rev ? b : a], B = P[rev ? a : b]; c.globalAlpha = on ? .9 : .2; c.strokeStyle = col; c.lineWidth = on ? 2.6 : 1.3; c.beginPath(); c.moveTo(A.x, A.y); c.lineTo(B.x, B.y); c.stroke();
    if (on) for (let k = 0; k < 3; k++) { const t = (t0 + k / 3) % 1; c.fillStyle = '#fff'; c.beginPath(); c.arc(A.x + (B.x - A.x) * t, A.y + (B.y - A.y) * t, 4, 0, TAU); c.fill(); c.stroke(); }
  }); c.globalAlpha = 1;
  Object.values(P).forEach(n => { const bw = 262, bh = 54, x = n.x - bw / 2, y = n.y - bh / 2; c.fillStyle = card; c.strokeStyle = n.c; c.lineWidth = 2; c.fillRect(x, y, bw, bh); c.strokeRect(x, y, bw, bh); c.fillStyle = n.c; c.fillRect(x, y, 6, bh); c.fillStyle = ink; c.font = '700 12px ' + DISP; c.textAlign = 'left'; c.fillText(n.t, x + 14, y + 22); c.fillStyle = mut; c.font = '500 10px JetBrains Mono, monospace'; c.fillText(n.s.slice(0, 38), x + 14, y + 40); });
}
$('mx').onclick = () => { $('modal').classList.remove('open'); lab.type = null; };
$('modal').addEventListener('click', e => { if (e.target.id === 'modal') { $('modal').classList.remove('open'); lab.type = null; } });

/* ───────────────────────── frame loop ───────────────────────── */
/* NIDAAN: the view is drawn only while something in it moves or has just changed, not 60 times a second (a parked
   coach kept a depot PC busy). wake() asks for drawing, shadows included; the pointer over the view asks without
   shadows; the camera, the explode, the pantograph and the flasher are watched here. Once a second it is drawn
   anyway, so nothing missed stays wrong for long. */
const idle = { until: 0, shadows: true, at: 0, drew: false, flash: null, n: 0, slow: 0 };
function wake(ms) { idle.until = Math.max(idle.until, performance.now() + (ms || 250)); idle.shadows = true; }
['pointerdown', 'pointerup', 'click', 'input', 'change', 'keydown', 'message', 'resize'].forEach(t => window.addEventListener(t, () => wake(), true));
['pointermove', 'wheel'].forEach(t => window.addEventListener(t, e => { if (e.target === $('gl')) idle.until = Math.max(idle.until, performance.now() + 150); }, { capture: true, passive: true }));
if (document.fonts) document.fonts.addEventListener('loadingdone', () => { redrawDecals(); wake(); });
const camMoves = c => Math.abs(c.yaw - c.tYaw) + Math.abs(c.pitch - c.tPitch) > 3e-4 || Math.abs(c.dist - c.tDist) > 2e-3 || c.tgt.distanceTo(c.tTgt) > 1e-3;
let last = performance.now();
function frame(ts) {
  const gap = (ts - last) / 1000, dt = Math.min(.05, gap); last = ts;
  state.t += dt;
  const k = 1 - Math.exp(-9 * dt);
  state.explode += (state.target - state.explode) * k;
  if (Math.abs(state.target - state.explode) < 5e-4) state.explode = state.target;
  const flash = state.lights && state.lead && Math.sin(state.t * 7) > 0;
  const moves = state.run || state.sim || state.explode !== state.target || (pan && Math.abs(pan.k - (state.panto ? 1 : 0)) > .002), late = ts - idle.at > 1000;
  const draw = moves || late || idle.shadows || ts < idle.until || camMoves(cam) || (flashRefs.length > 0 && flash !== idle.flash);
  if (draw) {
    if (idle.drew && !idle.fixed) {   // a slow PC: under 22 frames a second while moving, draw fewer pixels
      idle.n++; idle.slow += (gap - idle.slow) * .1;
      if (idle.n > 30 && idle.slow > .045 && renderer) { idle.fixed = true; renderer.setPixelRatio(Math.min(renderer.getPixelRatio(), .8)); }
    }
    idle.at = ts; idle.flash = flash;
    if (renderer) renderer.shadowMap.needsUpdate = moves || late || idle.shadows;
    idle.shadows = ts < idle.until && idle.shadows;
  }
  idle.drew = draw;
  if (draw && renderer && !state.ga) {
    const st = $('stage'), w = st.clientWidth, h = st.clientHeight;
    if (renderer.domElement.width !== Math.floor(w * renderer.getPixelRatio())) renderer.setSize(w, h, false);
    camera.aspect = w / h; camera.updateProjectionMatrix();
    stepCam(cam, k); placeCam(camera, cam);
    const e = state.explode;
    parts.forEach(p => { p.g.visible = !!state.vis[p.layer] && !p.hide && !(state.cut && (p.id === 'ceiling' || p.id === 'safety_roof')); p.g.position.set(p.vec.x * e, p.vec.y * e, p.vec.z * e); });
    trackGroup.position.y = -2.75 * e; trackGroup.visible = state.vis[5] && cam.pitch > -.1;
    if (pan) { const tk = state.panto ? 1 : 0; if (Math.abs(pan.k - tk) > .002) pan.set(pan.k + (tk - pan.k) * (1 - Math.exp(-3.5 * dt))); }
    if (oheRoot) oheRoot.visible = state.explode < .12 || state.run;
    if (state.run) {
      state.runX += state.speed / 3.6 * dt; stepScenery(); const sw = Math.min(1, state.speed / 50);
      const sg = consist || coachGroup; sg.position.y = Math.sin(state.t * 13) * .004 * sw; if (!consist) sg.rotation.z = Math.sin(state.t * 6.1) * .0012 * sw; updateConsist(dt);
    }
    if (state.sim || state.run) { const om = state.run ? state.speed / 3.6 / .476 : 6; spinners.forEach(s => s.obj.rotation.z -= dt * om); fans.forEach(f => f.rotation.y += dt * 14); }
    flashRefs.forEach(x => { const on = flash; x.m.opacity = on ? (state.night ? .9 : .3) : 0; x.o.visible = on; });
    processHover(); renderer.render(scene, camera); drawCallouts(w, h);
  }
  if (draw && state.ga) drawGA();
  if (lab.type && lab.r) {
    const a = document.querySelector('.mcv'), w = a.clientWidth, h = a.clientHeight;
    if (lab.type === 'ns') { const cv = $('m2d'), dpr = Math.min(devicePixelRatio || 1, 2); if (cv.width !== w * dpr) { cv.width = w * dpr; cv.height = h * dpr; } const c = cv.getContext('2d'); c.setTransform(dpr, 0, 0, dpr, 0, 0); drawNS(c, w, h); }
    else {
      lab.r.setSize(w, h, false); lab.camera.aspect = w / h; lab.camera.updateProjectionMatrix(); stepCam(lab.cam, k); placeCam(lab.camera, lab.cam);
      if (lab.type === 'bogie') {
        lab.list.forEach(c => c.g.position.set(c.vec[0] * lab.explode * 1.6, c.vec[1] * lab.explode * 1.6, c.vec[2] * lab.explode * 1.6));
        const om = (lab.speed / 3.6) / .476; lab.spin.forEach(s => s.obj.rotation.z -= om * dt * .25);
      } else {
        const om = (lab.speed / 3.6) / (lab.worn ? .4385 : .476);
        lab.ang += om * dt * .08; lab.pin.rotation.x = lab.ang * 98 / 19; lab.rotor.rotation.x = lab.ang * 98 / 19; lab.bull.rotation.x = -lab.ang; lab.axle.rotation.x = -lab.ang;
        lab.gearList.forEach(p => p.m.position.copy(p.base).addScaledVector(p.ev, lab.explode));
      }
      lab.r.render(lab.scene, lab.camera);
    }
  }
  requestAnimationFrame(frame);
}

/* ───────────────────────── coach switching, formation strip, train tab ───────────────────────── */
/* the rake shown: 8, 16 or 20 coaches (a running train is rebuilt) */
function setCars(n) {
  if (!FORMATIONS[n] || FORMATION === FORMATIONS[n]) return;
  FORMATION = FORMATIONS[n];
  if (!FORMATION.includes(state.type)) { if (state.run) { destroyConsist(); buildConsist(); } setCoach('DTC', 1); return; }   // no NDTC on 8 cars
  if (FORMATION[state.pos - 1] !== state.type) state.pos = FORMATION.indexOf(state.type) + 1;   // off the rake, or another type there
  if (state.run) { destroyConsist(); buildConsist(); applyMaterials(); renderParts($('q').value || ''); select(state.sel); }
  updateCoachUI();
}
const seatingOf = pos => EXEC().includes(pos) ? 'ec' : 'cc';
function setCoach(type, pos) {
  if (!FORMATION.includes(type)) setCars(16);   // an NDTC picked on the 8-car rake
  state.type = type; state.pos = pos || (FORMATION.indexOf(type) + 1);
  state.variant = seatingOf(state.pos);
  if (state.run) { renderParts($('q').value || ''); select(state.sel); updateCoachUI(); preset(state.preset); return; }          // the whole train is already built: just move the focus
  clearCoach(); buildCoach(type); state.hov = null;
  if (seatParts.ec) { seatParts.cc.hide = state.variant !== 'cc'; seatParts.ec.hide = state.variant !== 'ec'; }
  redrawDecals(); applyMaterials(); applyScene(); renderParts($('q').value || ''); select(state.sel); updateCoachUI(); preset(state.preset);
}
function renderRake() {
  $('rake').innerHTML = FORMATION.map((t, i) => `<button class="rk ${COACH_TYPES[t].cls}${i + 1 === state.pos ? ' on' : ''}${i % 4 === 3 && i < FORMATION.length - 1 ? ' gap' : ''}" data-pos="${i + 1}" title="${coachLabel(i + 1)}: ${COACH_TYPES[t].name}"><b>${coachLabel(i + 1)}</b><span>${t}</span></button>`).join('');
  $('rake').querySelectorAll('button').forEach(b => b.onclick = () => setCoach(FORMATION[b.dataset.pos - 1], +b.dataset.pos));
}
const coachId = n => state.zone + ' ' + coachNo(n);
function renderTrain() {
  const CT = COACH_TYPES[state.type];
  $('tab-train').innerHTML = `<div class="hd"><span class="tag">${coachLabel(state.pos)} · ${state.type}</span><div class="ttl">${esc(CT.name)}</div><div class="lyl">${esc(CT.bu)} · ${esc(CT.qty)} · ${esc(CT.pw)}</div></div>
    <p class="t">${esc(CT.blurb)}</p>
    <div class="kv">${CT.facts.map(k => `<div><b>${esc(k[0])}</b><span>${esc(k[1])}</span></div>`).join('')}</div>
    <h4>Identification (edit: the 3D decals and boards update)</h4>
    <div class="form"><label>Zone<select id="inZone">${Object.keys(ZONES).map(z => `<option value="${z}"${z === state.zone ? ' selected' : ''}>${z}  ${ZONES[z]}</option>`).join('')}</select></label><label>Coach no. of C1<input id="inBase" maxlength="6" value="${state.base}"></label><label>Train no.<input id="inNo" maxlength="5" value="${esc(state.trainNo)}"></label><label class="w">Destination board<input id="inDest" maxlength="22" value="${esc(state.dest)}"></label></div>
    <p class="t" style="font-size:11.5px;color:var(--tx3)">Side markings copy what is on the real coaches: the owning-zone code in Hindi and English with a six-digit coach number (top, left), a small LED board reading the coach code and "Vande Bharat" (top, right), the "वंदे भारत EXPRESS" logo and "INDIAN RAILWAYS" lettering (lower body). The order of the ${FORMATION.length} coaches follows the ICF formation revised in 12/2021 (the two 2019 rakes differ); chair cars are coded C and executive cars E, and the C numbers leave out the E coaches. The coach numbers here are illustrative, not a real rake.</p>
    <h4>All ${FORMATION.length} coaches (click to open)</h4>
    <div class="seg" id="cars" style="margin:4px 0 8px;grid-template-columns:repeat(3,1fr)">${Object.keys(FORMATIONS).map(n => `<button type="button" data-cars="${n}" class="${+n === FORMATION.length ? 'on' : ''}">${n} coaches</button>`).join('')}</div>
    <table class="st form-t"><thead><tr><th>Coach</th><th>Type</th><th>ID</th><th>Seats</th><th>Carries</th></tr></thead><tbody>${FORMATION.map((t, i) => { const C = COACH_TYPES[t]; return `<tr data-pos="${i + 1}" class="${i + 1 === state.pos ? 'sel' : ''}"><td>${coachLabel(i + 1)}</td><td><span class="pill ${C.cls}">${t}</span></td><td class="cid">${esc(coachId(i + 1))}</td><td>${seatingOf(i + 1) === 'ec' ? '52 executive' : parseInt(C.seats)}</td><td>${t === 'TC' ? 'Pantograph, transformer' : t === 'MC' ? 'Motors, converter' : t === 'DTC' ? 'Cab, compressor' : '415 V contactor, compressor, battery'}</td></tr>`; }).join('')}</tbody></table>
    <h4>Basic units (as numbered on the driver display)</h4><ul class="pl">${BU_NAMES[FORMATION.length].map((b, k) => `<li>BU${b}: ${coachLabel(4 * k + 1)} to ${coachLabel(4 * k + 4)}, ${FORMATION.slice(4 * k, 4 * k + 4).join(' · ')}${k === 0 ? ' (end unit with front cab)' : k === BU_NAMES[FORMATION.length].length - 1 ? ' (end unit with rear cab)' : ' (middle unit)'}</li>`).join('')}</ul>
    <div class="note"><b>Reading the formation.</b> The pointed nose is on the DTC, the pantograph on the TC, and the traction motors under the MC. The NDTC is the plain trailer of each middle unit; the two middle units of a 16-car rake meet at their NDTCs, and an 8-car rake has none. Each 4-car unit has one pantograph; half of the ${FORMATION.length} coaches are powered.</div>`;
  const refreshIds = () => document.querySelectorAll('.cid').forEach((el, i) => el.textContent = coachId(i + 1));
  const bind = (id, key, up) => { $(id).oninput = e => { state[key] = up ? e.target.value.toUpperCase() : e.target.value; redrawDecals(); }; };
  bind('inNo', 'trainNo', false); bind('inDest', 'dest', true);
  $('inZone').onchange = e => { state.zone = e.target.value; redrawDecals(); refreshIds(); };
  $('inBase').oninput = e => { const v = parseInt(e.target.value.replace(/\D/g, ''), 10); if (v > 99999) { state.base = v; redrawDecals(); refreshIds(); } };
  $('tab-train').querySelectorAll('tbody tr').forEach(r => r.onclick = () => setCoach(FORMATION[r.dataset.pos - 1], +r.dataset.pos));
  $('cars').querySelectorAll('button').forEach(b => b.onclick = () => setCars(+b.dataset.cars));
}
function updateCoachUI() {
  if (state.seatPos !== state.pos + '/' + FORMATION.length) {   // another coach: its own seating (the CC / EC buttons then override it)
    state.seatPos = state.pos + '/' + FORMATION.length; state.variant = seatingOf(state.pos);
    if (seatParts.ec) { seatParts.cc.hide = state.variant !== 'cc'; seatParts.ec.hide = state.variant !== 'ec'; }
    redrawDecals();
  }
  const T = state.type, CT = COACH_TYPES[T], vis = (id, on) => { const e = $(id); if (e) e.style.display = on ? '' : 'none'; };
  document.querySelectorAll('#coachSel button').forEach(b => b.classList.toggle('on', b.dataset.type === T));
  $('coachBlurb').innerHTML = `<b>${esc(CT.name)}</b> · ${esc(CT.qty)}`;
  vis('lLead', T === 'DTC'); vis('variants', T === 'MC' || T === 'NDTC'); vis('varh', T === 'MC' || T === 'NDTC'); vis('lPanto', T === 'TC');
  document.querySelectorAll('#variants button').forEach(b => b.classList.toggle('on', b.dataset.var === state.variant));
  document.querySelector('[data-cam="nose"]').style.display = T === 'DTC' ? '' : 'none';
  vis('openGear', T === 'MC'); $('openBogie').querySelector('b').textContent = T === 'MC' ? 'Motor bogie lab' : 'Trailer bogie lab';
  $('brandSub').textContent = `Coach ${state.pos} of ${FORMATION.length} · ${CT.name}`;   // NIDAAN: rebrand
  renderRake(); renderTrain();
}

/* ───────────────────────── init ───────────────────────── */
function init() {
  renderLayers(); renderStatic();
  document.querySelectorAll('.tabs button').forEach(b => b.onclick = () => tab(b.dataset.tab));
  $('q').oninput = e => renderParts(e.target.value);
  $('explode').oninput = e => { state.target = e.target.value / 100; $('exv').textContent = e.target.value + '%'; };
  document.querySelectorAll('#modes button').forEach(b => b.onclick = () => setMode(b.dataset.mode));
  document.querySelectorAll('#coachSel button').forEach(b => b.onclick = () => setCoach(b.dataset.type));
  document.querySelectorAll('#variants button').forEach(b => b.onclick = () => {
    state.variant = b.dataset.var; document.querySelectorAll('#variants button').forEach(x => x.classList.toggle('on', x === b));
    if (seatParts.ec) { seatParts.cc.hide = state.variant !== 'cc'; seatParts.ec.hide = state.variant !== 'ec'; } redrawDecals();
  });
  document.querySelectorAll('#cams button').forEach(b => b.onclick = () => preset(b.dataset.cam));
  $('tLabels').onchange = e => state.labels = e.target.checked; $('tSim').onchange = e => state.sim = e.target.checked;
  $('tPanto').onchange = e => state.panto = e.target.checked;
  $('tEdges').onchange = e => { state.edges = e.target.checked; applyMaterials(); };
  $('tTheme').onchange = e => setDark(e.target.checked);
  document.querySelectorAll('#scene button').forEach(b => b.onclick = () => setScene(b.dataset.sc === 'night'));
  $('tGuides').onchange = e => state.guides = e.target.checked;
  $('tLights').onchange = e => { state.lights = e.target.checked; applyLights(); };
  $('tLead').onchange = e => { state.lead = e.target.checked; applyLights(); };
  $('btnRun').onclick = () => setRun(!state.run);
  $('runSpeed').oninput = e => { state.speed = +e.target.value; $('spv').textContent = state.speed + ' km/h'; $('spdv').textContent = state.speed; };
  $('sideToggle').onclick = toggleSide;
  document.addEventListener('keydown', e => {
    const t = e.target, typing = t && /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName) && t.type !== 'checkbox' && t.type !== 'range';
    if (e.key === 'Escape') { if ($('modal').classList.contains('open')) return; if (typing) { t.blur(); return; } if (state.sel) deselect(); }
    else if ((e.key === 'i' || e.key === 'I') && !typing && !e.ctrlKey && !e.metaKey && !e.altKey) toggleSide();
  });
  $('btnGA').onclick = e => { if (!state.ga && state.run) setRun(false); state.ga = !state.ga; e.target.classList.toggle('on', state.ga); $('ga').classList.toggle('on', state.ga); $('callouts').style.display = state.ga ? 'none' : 'block'; };
  $('openBogie').onclick = () => openModal('bogie'); $('openGear').onclick = () => openModal('gear'); $('openNS').onclick = () => openModal('ns');

  try {
    renderer = new THREE.WebGLRenderer({ canvas: $('gl'), antialias: true, alpha: true, powerPreference: 'high-performance' });
  } catch (e) { $('nogl').style.display = 'flex'; renderParts(); select(state.sel); updateCoachUI(); requestAnimationFrame(frame); return; }
  renderer.setPixelRatio(Math.min(devicePixelRatio || 1, 2)); renderer.outputEncoding = THREE.sRGBEncoding;
  renderer.toneMapping = THREE.ACESFilmicToneMapping; renderer.toneMappingExposure = 1.0;
  renderer.shadowMap.enabled = true; renderer.shadowMap.type = THREE.PCFSoftShadowMap; renderer.shadowMap.autoUpdate = false;   // NIDAAN: asked for in frame()
  scene = new THREE.Scene(); camera = new THREE.PerspectiveCamera(32, 1, .3, 1800);
  scene.environment = makeEnv(renderer); key = addLights(scene, true);
  hemiL = scene.children.find(c => c.isHemisphereLight); fillL = scene.children.filter(c => c.isDirectionalLight)[1];
  coachGroup = new THREE.Group(); scene.add(coachGroup);
  buildTrack(); attachOrbit($('gl'), cam, onHover, onClick);
  const q = new URLSearchParams(location.search), qt = (q.get('coach') || '').toUpperCase();
  if (FORMATIONS[q.get('cars')]) FORMATION = FORMATIONS[q.get('cars')];
  setCoach(COACH_TYPES[qt] ? qt : 'DTC'); setMode('classic');
  window.__coach = { state, parts, cam, select, deselect, preset, setMode, setCoach, setCars, setScene, setRun, applyLights, scene, renderer,
    applyMaterials, setExplode, renderLayers, updateCoachUI, setDark, camera, wake, PINS };   // NIDAAN: used by viewer-bridge.js
  requestAnimationFrame(frame);
}
init();
})();
