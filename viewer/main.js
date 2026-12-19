import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import GEOM from './geom.json';
import PLANS from './plans.json';

/* ------------------------------------------------------------------ *
 *  叠墅 4 层立体复原 · 白模
 *  坐标：X 东 / Y 北 / Z 上（three.js 中 wx=X, wy=Z, wz=-Y）
 * ------------------------------------------------------------------ */

const ACCENT = { B2: '#6b7f99', B1: '#4a8a8c', F1: '#b08348', F2: '#a86868' };
const ORDER = ['B2', 'B1', 'F1', 'F2'];
const TYPE_COLOR = {
  '卧室': '#e8dcc8', '客厅': '#e6e2d6', '餐厅': '#e6e2d6', '玄关': '#e2ded2',
  '门厅': '#e2ded2', '过道': '#e4e2dc', '卫生间': '#cfdde2', '储物间': '#d8d6d0',
  '楼梯': '#c9c6bd', '阳台': '#d7e2d2', '露台': '#d7e2d2', '花园': '#cfe0c8',
  '地下室': '#dedbd2',
};
const TYPE_GROUP = {
  '卧室': '卧室', '客厅': '公共', '餐厅': '公共', '玄关': '公共', '门厅': '公共', '过道': '公共',
  '卫生间': '卫浴', '储物间': '储藏', '楼梯': '楼梯', '阳台': '户外', '露台': '户外', '花园': '户外',
  '地下室': '地下室',
};

const params = new URLSearchParams(location.search);
const state = {
  levels: { B2: true, B1: true, F1: true, F2: true },
  explode: 0, labels: true, tint: true, plan: false, scale: 1,
  cut: false, cutDir: 'x', cutPos: 0.5, sel: null, ui: true,
};
for (const k of ['B2', 'B1', 'F1', 'F2']) state.levels[k] = true;
if (params.get('levels')) {
  const on = params.get('levels').split(',');
  for (const k of ORDER) state.levels[k] = on.includes(k);
}
if (params.has('explode')) state.explode = +params.get('explode');
if (params.has('labels')) state.labels = params.get('labels') === '1';
if (params.has('tint')) state.tint = params.get('tint') === '1';
if (params.has('plan')) state.plan = params.get('plan') === '1';
if (params.has('cut')) state.cut = params.get('cut') === '1';
if (params.has('cutDir')) state.cutDir = params.get('cutDir');
if (params.has('cutPos')) state.cutPos = +params.get('cutPos');
if (params.has('ui')) state.ui = params.get('ui') === '1';
if (params.has('scale')) state.scale = +params.get('scale');

/* ---------- renderer / scene ---------- */
const canvas = document.getElementById('c');
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, preserveDrawingBuffer: true });
renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
renderer.localClippingEnabled = true;
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;

const scene = new THREE.Scene();
scene.background = new THREE.Color('#f3f2ee');

const camera = new THREE.PerspectiveCamera(32, 1, 0.5, 400);
const controls = new OrbitControls(camera, canvas);
controls.enableDamping = true;
controls.dampingFactor = 0.08;

scene.add(new THREE.HemisphereLight('#ffffff', '#d8d4cc', 1.05));
const sun = new THREE.DirectionalLight('#ffffff', 1.25);
sun.position.set(18, 30, 14);
sun.castShadow = true;
sun.shadow.mapSize.set(2048, 2048);
sun.shadow.camera.left = -26; sun.shadow.camera.right = 26;
sun.shadow.camera.top = 30; sun.shadow.camera.bottom = -30;
sun.shadow.camera.near = 1; sun.shadow.camera.far = 90;
sun.shadow.bias = -0.0005;
sun.shadow.intensity = 0.45;
scene.add(sun);
const fill = new THREE.DirectionalLight('#ffffff', 0.35);
fill.position.set(-16, 14, -12);
scene.add(fill);

/* ---------- materials ---------- */
const clipPlanes = [];
const M = {
  wall: new THREE.MeshStandardMaterial({ color: '#f6f5f1', roughness: 0.92, metalness: 0, side: THREE.DoubleSide }),
  wallLow: new THREE.MeshStandardMaterial({ color: '#e9e7e0', roughness: 0.95, metalness: 0, side: THREE.DoubleSide }),
  slab: new THREE.MeshStandardMaterial({ color: '#dedbd3', roughness: 0.95, metalness: 0, side: THREE.DoubleSide }),
  stair: new THREE.MeshStandardMaterial({ color: '#d2cfc6', roughness: 0.9, metalness: 0, side: THREE.DoubleSide }),
  glass: new THREE.MeshStandardMaterial({ color: '#9fc4d6', roughness: 0.2, metalness: 0, transparent: true, opacity: 0.32 }),
  ground: new THREE.MeshStandardMaterial({ color: '#e4e2db', roughness: 1, metalness: 0 }),
  edge: new THREE.LineBasicMaterial({ color: '#8b877d', transparent: true, opacity: 0.55 }),
  edgeStrong: new THREE.LineBasicMaterial({ color: '#5d594f', transparent: true, opacity: 0.8 }),
};
for (const k of Object.keys(M)) if (M[k].isMaterial && k !== 'edge' && k !== 'edgeStrong') M[k].clippingPlanes = clipPlanes;
M.edge.clippingPlanes = clipPlanes; M.edgeStrong.clippingPlanes = clipPlanes;

/* ---------- helpers ---------- */
function shapeOf(poly) {
  const s = new THREE.Shape();
  poly.forEach(([x, y], i) => (i ? s.lineTo(x, y) : s.moveTo(x, y)));
  s.closePath();
  return s;
}
function boxMesh(x1, y1, x2, y2, z0, z1, mat, edgeMat) {
  const g = new THREE.BoxGeometry(x2 - x1, z1 - z0, y2 - y1);
  const m = new THREE.Mesh(g, mat);
  m.position.set((x1 + x2) / 2, (z0 + z1) / 2, -(y1 + y2) / 2);
  m.castShadow = true; m.receiveShadow = true;
  if (edgeMat) {
    const e = new THREE.LineSegments(new THREE.EdgesGeometry(g), edgeMat);
    m.add(e);
  }
  return m;
}
function openingHeights(kind, h) {
  const cfg = GEOM.meta.standards;
  if (kind === 'door') return [0, Math.min(cfg.door_h, h)];
  if (kind === 'slide') return [0, Math.min(cfg.slide_head, h)];
  if (kind === 'window') return [Math.min(cfg.window_sill, h), Math.min(cfg.window_head, h)];
  return [0, h]; // gate / open
}
function wallBoxes(rect, h, ops) {
  const [x1, y1, x2, y2] = rect;
  const alongX = ops.length ? ops[0].axis === "x" : (x2 - x1) >= (y2 - y1);
  const a0 = alongX ? x1 : y1, a1 = alongX ? x2 : y2;
  const b0 = alongX ? y1 : x1, b1 = alongX ? y2 : x2;
  const list = ops.map(o => ({ s0: o.span[0], s1: o.span[1], kind: o.kind }))
    .sort((p, q) => p.s0 - q.s0);
  const out = [];
  const add = (s0, s1, z0, z1, glass) => {
    if (s1 - s0 < 1e-3 || z1 - z0 < 1e-3) return;
    out.push(alongX ? { r: [s0, b0, s1, b1], z0, z1, glass } : { r: [b0, s0, b1, s1], z0, z1, glass });
  };
  let cur = a0;
  for (const o of list) {
    const s0 = Math.max(cur, o.s0), s1 = Math.min(a1, o.s1);
    if (s1 <= s0) continue;
    if (s0 > cur) add(cur, s0, 0, h, false);
    const [sill, head] = openingHeights(o.kind, h);
    if (sill > 0) add(s0, s1, 0, sill, false);
    if (head < h) add(s0, s1, head, h, false);
    if (o.kind === 'window') add(s0, s1, sill, head, true);
    cur = Math.max(cur, s1);
  }
  if (cur < a1) add(cur, a1, 0, h, false);
  return out;
}
/** 斜底六面体（梯段踏步） */
function stepMesh(xa, xb, y1, y2, zbA, zbB, zt, mat, edgeMat) {
  const g = new THREE.BoxGeometry(1, 1, 1);
  const p = g.attributes.position;
  for (let i = 0; i < p.count; i++) {
    const ux = p.getX(i), uy = p.getY(i), uz = p.getZ(i);
    const x = ux < 0 ? xa : xb;
    const bottom = uy < 0;
    const z = bottom ? (ux < 0 ? zbA : zbB) : zt;
    const y = uz < 0 ? y1 : y2;
    p.setXYZ(i, x, z, -y);
  }
  g.computeVertexNormals();
  const m = new THREE.Mesh(g, mat);
  m.castShadow = true; m.receiveShadow = true;
  if (edgeMat) m.add(new THREE.LineSegments(new THREE.EdgesGeometry(g, 20), edgeMat));
  return m;
}

/* ---------- build levels ---------- */
const root = new THREE.Group();
scene.add(root);
const levelGroups = {};
const roomMeshes = [];
const labelItems = [];
const planMeshes = {};
const textures = [];
const slabOccluders = [];

GEOM.levels.forEach((lv) => {
  const g = new THREE.Group();
  g.name = lv.id;
  const z0 = lv.floor;

  // 楼板
  const shape = shapeOf(lv.slab);
  lv.holes.forEach(([x1, y1, x2, y2]) => {
    const p = new THREE.Path();
    p.moveTo(x1, y1); p.lineTo(x2, y1); p.lineTo(x2, y2); p.lineTo(x1, y2); p.closePath();
    shape.holes.push(p);
  });
  const sg = new THREE.ExtrudeGeometry(shape, { depth: lv.slab_t, bevelEnabled: false });
  sg.rotateX(-Math.PI / 2);
  const slab = new THREE.Mesh(sg, M.slab);
  slab.position.y = z0 - lv.slab_t;
  slab.receiveShadow = true; slab.castShadow = true;
  slab.add(new THREE.LineSegments(new THREE.EdgesGeometry(sg, 30), M.edge));
  slab.userData.lv = lv.id;
  slabOccluders.push(slab);
  g.add(slab);

  // 附加板（花园 / 露台）
  lv.extra.forEach((ex) => {
    const eg = new THREE.ExtrudeGeometry(shapeOf(ex.poly), { depth: 0.08, bevelEnabled: false });
    eg.rotateX(-Math.PI / 2);
    const em = new THREE.Mesh(eg, ex.kind === 'garden' ? M.ground : M.slab);
    em.position.y = z0 - 0.08;
    em.receiveShadow = true;
    em.add(new THREE.LineSegments(new THREE.EdgesGeometry(eg, 30), M.edge));
    em.userData.lv = lv.id;
    slabOccluders.push(em);
    g.add(em);
  });

  // 墙体
  lv.walls.forEach((w, i) => {
    const ops = lv.openings.filter(o => o.wall === i);
    const mat = w.low ? M.wallLow : M.wall;
    wallBoxes(w.rect, w.h, ops).forEach((b) => {
      if (b.glass) {
        const [x1, y1, x2, y2] = b.r;
        const t = 0.04;
        const horiz = ops[0].axis === "x";
        const r = horiz ? [x1, (y1 + y2) / 2 - t / 2, x2, (y1 + y2) / 2 + t / 2] : [(x1 + x2) / 2 - t / 2, y1, (x1 + x2) / 2 + t / 2, y2];
        const gm = boxMesh(r[0], r[1], r[2], r[3], z0 + b.z0, z0 + b.z1, M.glass, null);
        gm.castShadow = false;
        g.add(gm);
      } else {
        g.add(boxMesh(b.r[0], b.r[1], b.r[2], b.r[3], z0 + b.z0, z0 + b.z1, mat, M.edge));
      }
    });
  });

  // 楼梯
  lv.stairs.forEach((s) => {
    if (s.kind === 'landing') {
      g.add(boxMesh(s.x1, s.y1, s.x2, s.y2, s.z - s.t, s.z, M.stair, M.edgeStrong));
      return;
    }
    for (const t of s.steps) {
      const reverse = t.xa > t.xb;
      g.add(stepMesh(Math.min(t.xa, t.xb), Math.max(t.xa, t.xb), s.y1, s.y2,
        reverse ? t.bottom_to : t.bottom_from, reverse ? t.bottom_from : t.bottom_to,
        t.top, M.stair, M.edgeStrong));
    }
  });

  // 房间地面（可点选 / 功能着色）
  lv.rooms.forEach((r, ri) => {
    const shapes = r.faces.map(face => {
      const shape = shapeOf(face.poly);
      shape.holes = face.holes.map(shapeOf);
      return shape;
    });
    const rg = new THREE.ShapeGeometry(shapes);
    rg.rotateX(-Math.PI / 2);
    const base = TYPE_COLOR[r.name] || '#e6e4dd';
    const mat = new THREE.MeshStandardMaterial({ color: base, roughness: 0.95, metalness: 0, clippingPlanes: clipPlanes });
    const mesh = new THREE.Mesh(rg, mat);
    mesh.position.y = z0 + 0.012;
    mesh.receiveShadow = true;
    mesh.userData = { level: lv.id, index: ri, room: r, base };
    g.add(mesh);
    roomMeshes.push(mesh);
    labelItems.push({ level: lv.id, index: ri, room: r, pos: new THREE.Vector3(r.center[0], z0 + 0.05, -r.center[1]) });
  });

  // 原图贴图
  const t = GEOM.meta.plans[lv.id];
  const tl = new THREE.TextureLoader();
  let tex;
  textures.push(new Promise((resolve,reject) => {
    tex = tl.load(PLANS[lv.id], resolve, undefined, reject);
  }));
  tex.colorSpace = THREE.SRGBColorSpace;
  const pw = t.width / t.sx, ph = t.height / t.sy;
  const px0 = (0 - t.ox) / t.sx + t.dx, py1 = (t.oy - 0) / t.sy + t.dy;
  const pg = new THREE.PlaneGeometry(pw, ph);
  pg.rotateX(-Math.PI / 2);
  const pm = new THREE.Mesh(pg, new THREE.MeshBasicMaterial({ map: tex, transparent: true, opacity: 0.92, clippingPlanes: clipPlanes }));
  pm.position.set(px0 + pw / 2, z0 + 0.03, -(py1 - ph / 2));
  pm.visible = false;
  g.add(pm);
  planMeshes[lv.id] = pm;

  g.traverse(o => { if (o.isMesh) o.userData.lv = lv.id; });
  root.add(g);
  levelGroups[lv.id] = g;
});

/* ---------- labels ---------- */
const labelLayer = document.getElementById('labels');
labelItems.forEach((it) => {
  const el = document.createElement('div');
  el.className = 'lb';
  el.dataset.level = it.level;
  const a = it.room.label_area;
  el.innerHTML = `<b>${it.room.name}${it.room.inferred ? '（推定）' : ''}</b><span>${a ? a.toFixed(1) + 'm²' : '—'}</span>`;
  el.style.setProperty('--accent', ACCENT[it.level]);
  el.addEventListener('click', () => select(it.level, it.index));
  labelLayer.appendChild(el);
  it.el = el;
});

/* ---------- explode / visibility / plan ---------- */
function applyState() {
  labTick = 0;
  root.scale.setScalar(state.scale);
  root.updateMatrixWorld(true);
  ORDER.forEach((id, i) => {
    const lv = GEOM.levels.find(l => l.id === id);
    const g = levelGroups[id];
    g.visible = state.levels[id];
    g.position.y = state.explode * 5.0 * i;
  });
  Object.values(planMeshes).forEach(m => (m.visible = state.plan));
  labelItems.forEach(it => (it.el.style.display = state.labels && state.levels[it.level] ? '' : 'none'));
  // 着色
  roomMeshes.forEach(m => {
    const u = m.userData;
    const isSel = state.sel && state.sel.level === u.level && state.sel.index === u.index;
    m.material.color.set(isSel ? '#f0c987' : (state.tint ? u.base : '#ecebe6'));
  });
  // 剖切
  clipPlanes.length = 0;
  if (state.cut) {
    const bb = bounds();
    if (state.cutDir === 'x') {
      const x = (bb.minX + (bb.maxX - bb.minX) * state.cutPos) * state.scale;
      clipPlanes.push(new THREE.Plane(new THREE.Vector3(-1, 0, 0), x));
    } else {
      const z = (bb.minZ + (bb.maxZ - bb.minZ) * state.cutPos) * state.scale;
      clipPlanes.push(new THREE.Plane(new THREE.Vector3(0, 0, 1), -z));
    }
  }
  document.querySelectorAll('.lvbtn').forEach(b => b.classList.toggle('on', state.levels[b.dataset.id]));
  const ex = document.getElementById('explode'); if (ex) ex.value = state.explode;
  const sc = document.getElementById('scale'); if (sc) sc.value = state.scale;
  const vs = document.getElementById('v-scale'); if (vs) vs.textContent = state.scale.toFixed(2) + '×';
  document.getElementById('v-explode').textContent = state.explode.toFixed(2);
}
function bounds() {
  let minX = 1e9, maxX = -1e9, minZ = 1e9, maxZ = -1e9;
  GEOM.levels.forEach(lv => lv.slab.forEach(([x, y]) => {
    minX = Math.min(minX, x); maxX = Math.max(maxX, x);
    minZ = Math.min(minZ, -y); maxZ = Math.max(maxZ, -y);
  }));
  return { minX, maxX, minZ, maxZ };
}

/* ---------- selection ---------- */
function select(level, index) {
  state.sel = { level, index };
  const lv = GEOM.levels.find(l => l.id === level);
  const r = lv.rooms[index];
  const box = document.getElementById('info');
  const d = r.label_area ? ((r.area - r.label_area) / r.label_area * 100) : null;
  box.innerHTML = `
    <div class="ih" style="--accent:${ACCENT[level]}">${lv.name} · ${r.name}${r.inferred ? '（推定）' : ''}</div>
    <table>
      <tr><td>图面标注</td><td>${r.label_area ? r.label_area.toFixed(1) + ' m²' : '未标注'}</td></tr>
      <tr><td>平面分区</td><td>${r.area.toFixed(2)} m²</td></tr>
      <tr><td>扣洞后楼面</td><td>${r.floor_area.toFixed(2)} m²</td></tr>
      <tr><td>分区偏差</td><td>${d === null ? '—' : (d >= 0 ? '+' : '') + d.toFixed(1) + '%'}</td></tr>
      <tr><td>层高</td><td>${(lv.wall_h + lv.slab_t).toFixed(2)} m（假定）</td></tr>
      <tr><td>楼面标高</td><td>${lv.floor >= 0 ? '+' : ''}${lv.floor.toFixed(2)} m</td></tr>
    </table>
    <div class="note">${lv.note}</div>`;
  applyState();
}
window.select = select;

/* ---------- views ---------- */
function modelBox() {
  let minX = 1e9, maxX = -1e9, minY = 1e9, maxY = -1e9, minZ = 1e9, maxZ = -1e9;
  GEOM.levels.forEach((lv, i) => {
    if (!state.levels[lv.id]) return;
    const off = state.explode * 5.0 * ORDER.indexOf(lv.id);
    lv.slab.concat(lv.extra.flatMap(e => e.poly)).forEach(([x, y]) => {
      minX = Math.min(minX, x); maxX = Math.max(maxX, x);
      minZ = Math.min(minZ, -y); maxZ = Math.max(maxZ, -y);
    });
    minY = Math.min(minY, lv.floor - lv.slab_t + off);
    maxY = Math.max(maxY, lv.floor + lv.wall_h + off);
  });
  if (minX > maxX) { minX = 0; maxX = 9; minZ = -24; maxZ = 0; minY = -6; maxY = 6; }
  const k = state.scale;
  return { minX: minX * k, maxX: maxX * k, minY: minY * k, maxY: maxY * k, minZ: minZ * k, maxZ: maxZ * k };
}
function setView(name) {
  const b = modelBox();
  const c = new THREE.Vector3((b.minX + b.maxX) / 2, (b.minY + b.maxY) / 2, (b.minZ + b.maxZ) / 2);
  const size = Math.max(b.maxX - b.minX, b.maxY - b.minY, b.maxZ - b.minZ);
  const d = size * 2.35 + 6;
  const dir = {
    iso: [0.62, 0.52, 0.72], ne: [-0.62, 0.52, -0.72], top: [0, 1, 0.0001],
    front: [0, 0.06, 1], side: [1, 0.06, 0], low: [0.7, -0.2, 0.75],
  }[name] || [0.62, 0.52, 0.72];
  const v = new THREE.Vector3(...dir).normalize();
  camera.position.copy(c).addScaledVector(v, d);
  controls.target.copy(c);
  camera.up.set(0, 1, 0);
  if (name === 'top') camera.up.set(0, 0, -1);
  controls.update();
}
window.setView = setView;
window.setState = (o) => { Object.assign(state, o); applyState(); };

/* ---------- loop ---------- */
function resize() {
  const w = canvas.clientWidth, h = canvas.clientHeight;
  renderer.setSize(w, h, false);
  camera.aspect = w / h;
  camera.updateProjectionMatrix();
}
window.addEventListener('resize', resize);
const v3 = new THREE.Vector3();
const occRay = new THREE.Raycaster();
function topVisibleLevel() {
  let top = null;
  ORDER.forEach(id => { if (state.levels[id]) top = id; });
  return top;
}
const occluders = slabOccluders;
let labTick = 0;
function updateLabels() {
  const w = canvas.clientWidth, h = canvas.clientHeight;
  const items = [];
  labelItems.forEach((it) => {
    if (!state.labels || !state.levels[it.level]) { it.el.style.display = 'none'; return; }
    const i = ORDER.indexOf(it.level);
    v3.copy(it.pos); v3.y += state.explode * 5.0 * i;
    v3.multiplyScalar(state.scale);
    const dist = v3.distanceTo(camera.position);
    v3.project(camera);
    if (v3.z > 1 || v3.z < -1) { it.el.style.display = 'none'; return; }
    it.el.style.display = '';
    items.push({ it, x: (v3.x * 0.5 + 0.5) * w, y: (-v3.y * 0.5 + 0.5) * h, dist });
  });
  // 遮挡检测（每 4 帧一次）
  if (labTick++ % 4 === 0) {
    items.forEach(({ it, dist }) => {
      const i = ORDER.indexOf(it.level);
      v3.copy(it.pos); v3.y += state.explode * 5.0 * i;
      v3.multiplyScalar(state.scale);
      const dirv = v3.clone().sub(camera.position);
      const len = dirv.length(); dirv.normalize();
      occRay.set(camera.position, dirv); occRay.far = len - 0.35;
      const hit = occRay.intersectObjects(occluders.filter(o => state.levels[o.userData.lv]), false);
      it.occluded = hit.some(h => clipPlanes.every(p => p.distanceToPoint(h.point) >= 0));
      // 非顶层且未爆炸时，只显示户外空间标签（室内被上层遮挡）
      const top = topVisibleLevel();
      const outdoor = ['花园', '阳台', '露台'].includes(it.room.name);
      it.covered = (it.level !== top) && !outdoor && state.explode < 0.05;
      if (state.cut && clipPlanes.length) {
        const pl = clipPlanes[0];
        const wx = it.pos.x * state.scale, wz = it.pos.z * state.scale;
        const side = pl.normal.x * wx + pl.normal.z * wz + pl.constant;
        if (side < 0) it.covered = true;
      }
    });
  }
  // 重叠避让：远的先放，近的若冲突则下移
  items.sort((a, b) => a.dist - b.dist);   // 近的优先占位
  const placed = [];
  items.forEach((o) => {
    const it = o.it;
    const chosen = state.sel && state.sel.level === it.level && state.sel.index === it.index;
    if ((it.occluded || it.covered) && !chosen) {
      it.el.style.opacity = 0;
      it.el.style.pointerEvents = 'none';
      return;
    }
    const lw = it.el.offsetWidth || 70, lh = it.el.offsetHeight || 22;
    let y = o.y, ok = false;
    const step = lh + 3;
    for (const dy of [0, step, -step, step * 2, -step * 2]) {
      const yy = o.y + dy;
      const clash = placed.find(p => Math.abs(p.x - o.x) < (p.w + lw) / 2 + 2 && Math.abs(p.y - yy) < (p.h + lh) / 2 + 2);
      if (!clash) { y = yy; ok = true; break; }
    }
    if (ok) placed.push({ x: o.x, y, w: lw, h: lh });
    it.hidden = !ok;
    it.el.style.transform = `translate(-50%,-50%) translate(${o.x.toFixed(1)}px,${y.toFixed(1)}px)`;
    const isSel = state.sel && state.sel.level === it.level && state.sel.index === it.index;
    it.el.style.opacity = ((it.occluded || it.covered || it.hidden) && !isSel) ? 0.0 : 1;
    it.el.style.pointerEvents = it.hidden && !isSel ? 'none' : 'auto';
    it.el.style.zIndex = String(1000 - Math.round(o.dist));
  });
}
const _p0 = new THREE.Vector3(), _p1 = new THREE.Vector3(), _right = new THREE.Vector3();
function updateScaleBar() {
  const el = document.getElementById('scalebar');
  if (!el) return;
  const w = canvas.clientWidth;
  _right.setFromMatrixColumn(camera.matrixWorld, 0);
  const c = controls.target;
  _p0.copy(c).project(camera);
  const pxPerM = (() => {
    _p1.copy(c).addScaledVector(_right, state.scale).project(camera);
    return Math.abs(_p1.x - _p0.x) * w / 2;
  })();
  if (!isFinite(pxPerM) || pxPerM <= 0) return;
  let L = 1;
  for (const cand of [0.5, 1, 2, 5, 10, 20, 50]) { L = cand; if (cand * pxPerM >= 70) break; }
  el.style.width = Math.max(20, L * pxPerM).toFixed(0) + 'px';
  el.querySelector('span').textContent = L + ' m（模型）';
}
function renderOnce() {
  controls.update();
  renderer.render(scene, camera);
  updateLabels();
  updateScaleBar();
}
window.renderOnce = renderOnce;
function animate() {
  requestAnimationFrame(animate);
  if (window.__paused) return;
  renderOnce();
}

/* ---------- picking ---------- */
const ray = new THREE.Raycaster();
const mouse = new THREE.Vector2();
let downPos = null;
canvas.addEventListener('pointerdown', e => { downPos = [e.clientX, e.clientY]; });
canvas.addEventListener('pointerup', e => {
  if (!downPos) return;
  if (Math.hypot(e.clientX - downPos[0], e.clientY - downPos[1]) > 4) return;
  const r = canvas.getBoundingClientRect();
  mouse.x = ((e.clientX - r.left) / r.width) * 2 - 1;
  mouse.y = -((e.clientY - r.top) / r.height) * 2 + 1;
  ray.setFromCamera(mouse, camera);
  const hits = ray.intersectObjects(roomMeshes.filter(m => state.levels[m.userData.level]), false);
  const visible = hits.find(h => clipPlanes.every(p => p.distanceToPoint(h.point) >= 0));
  if (visible) select(visible.object.userData.level, visible.object.userData.index);
});

/* ---------- UI wiring ---------- */
document.querySelectorAll('.lvbtn').forEach(b => b.addEventListener('click', () => {
  state.levels[b.dataset.id] = !state.levels[b.dataset.id];
  applyState();
}));
document.getElementById('explode').addEventListener('input', e => { state.explode = +e.target.value; applyState(); });
document.getElementById('scale').addEventListener('input', e => { state.scale = +e.target.value; applyState(); });
document.getElementById('t-labels').addEventListener('change', e => { state.labels = e.target.checked; applyState(); });
document.getElementById('t-tint').addEventListener('change', e => { state.tint = e.target.checked; applyState(); });
document.getElementById('t-plan').addEventListener('change', e => { state.plan = e.target.checked; applyState(); });
document.getElementById('t-cut').addEventListener('change', e => { state.cut = e.target.checked; applyState(); });
document.getElementById('cutdir').addEventListener('change', e => { state.cutDir = e.target.value; applyState(); });
document.getElementById('cutpos').addEventListener('input', e => { state.cutPos = +e.target.value; applyState(); });
document.querySelectorAll('[data-view]').forEach(b => b.addEventListener('click', () => setView(b.dataset.view)));
const emptyInfo = document.getElementById('info').innerHTML;
document.getElementById('reset').addEventListener('click', () => {
  for (const k of ORDER) state.levels[k] = true;
  state.explode = 0; state.cut = false; state.sel = null; state.scale = 1;
  Object.assign(state,{labels:true,tint:true,plan:false,cutDir:'x',cutPos:.5});
  document.getElementById('info').innerHTML = emptyInfo;
  syncControls();
  applyState(); setView('iso');
});

/* ---------- init ---------- */
function syncControls() {
  document.getElementById('t-labels').checked = state.labels;
  document.getElementById('t-tint').checked = state.tint;
  document.getElementById('t-plan').checked = state.plan;
  document.getElementById('t-cut').checked = state.cut;
  document.getElementById('cutdir').value = state.cutDir;
  document.getElementById('cutpos').value = state.cutPos;
  document.getElementById('scale').value = state.scale;
}
syncControls();
if (!state.ui) document.body.classList.add('noui');
if (params.get('view')) setView(params.get('view')); else setView('iso');
if (params.get('sel')) { const [a, b] = params.get('sel').split(':'); select(a, +b); }
applyState();
resize();
animate();
Promise.all(textures).then(() => { renderOnce(); window.__ready = true; });
