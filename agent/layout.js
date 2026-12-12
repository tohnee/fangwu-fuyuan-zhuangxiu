import { fittings, labels } from "./model.js";

export const WALL_DEPTH = 0.13;
const ENTRANCE_DEPTH = 0.6; // Preview buffer on each side, in metres.
const EPS = 0.002;

// Axes are in plan coordinates (x, z). Positive Three.js yaw turns +X toward -Z.
function rectangle(x, z, width, depth, angle) {
  const cos = Math.cos(angle),
    sin = Math.sin(angle);
  const halfW = width / 2,
    halfD = depth / 2;
  return {
    x,
    z,
    halfW,
    halfD,
    cos,
    sin,
    extentX: Math.abs(cos) * halfW + Math.abs(sin) * halfD,
    extentZ: Math.abs(sin) * halfW + Math.abs(cos) * halfD,
  };
}

export function corners(b) {
  return [
    [-1, -1],
    [1, -1],
    [1, 1],
    [-1, 1],
  ].map(([u, v]) => [
    b.x + u * b.halfW * b.cos + v * b.halfD * b.sin,
    b.z - u * b.halfW * b.sin + v * b.halfD * b.cos,
  ]);
}

// Separating axis test. Bounding boxes alone give false positives at 45 degrees.
function overlaps(a, b) {
  const dx = b.x - a.x,
    dz = b.z - a.z;
  if (
    Math.abs(dx) >= a.extentX + b.extentX - EPS ||
    Math.abs(dz) >= a.extentZ + b.extentZ - EPS
  )
    return false;
  const cos = Math.abs(a.cos * b.cos + a.sin * b.sin);
  const sin = Math.abs(a.cos * b.sin - a.sin * b.cos);
  return (
    Math.abs(dx * a.cos - dz * a.sin) <
      a.halfW + b.halfW * cos + b.halfD * sin - EPS &&
    Math.abs(dx * a.sin + dz * a.cos) <
      a.halfD + b.halfW * sin + b.halfD * cos - EPS &&
    Math.abs(dx * b.cos - dz * b.sin) <
      b.halfW + a.halfW * cos + a.halfD * sin - EPS &&
    Math.abs(dx * b.sin + dz * b.cos) <
      b.halfD + a.halfW * sin + a.halfD * cos - EPS
  );
}

function placements(p, measure) {
  const depth = p.width / p.aspect;
  const barriers = p.walls.map((w) => {
    const dx = (w.x2 - w.x1) * p.width,
      dz = (w.y2 - w.y1) * depth;
    const thickness = w.kind === "door" ? 2 * ENTRANCE_DEPTH : WALL_DEPTH;
    return {
      kind: w.kind,
      ...rectangle(
        w.x1 * p.width + dx / 2,
        w.y1 * depth + dz / 2,
        Math.hypot(dx, dz),
        thickness,
        -Math.atan2(dz, dx),
      ),
    };
  });
  const items = p.rooms.flatMap((r, room) => {
    const region = {
      left: r.x * p.width,
      top: r.y * depth,
      w: r.w * p.width,
      d: r.h * depth,
    };
    const style = { ...p.style, ...r.style };
    return r.items.map((f, index) => {
      const size = measure(f.kind, style);
      const x = region.left + f.u * region.w,
        z = region.top + f.v * region.d;
      const floorStanding = !["rug", "pendant", "track"].includes(f.kind);
      return {
        room,
        index,
        region,
        kind: f.kind,
        floorStanding,
        ...rectangle(x, z, size.width, size.depth, (f.angle * Math.PI) / 180),
      };
    });
  });
  return { items, barriers };
}

function outside(b) {
  const r = b.region;
  return (
    b.x - b.extentX < r.left - EPS ||
    b.z - b.extentZ < r.top - EPS ||
    b.x + b.extentX > r.left + r.w + EPS ||
    b.z + b.extentZ > r.top + r.d + EPS
  );
}

function barrierIssue(b, barriers) {
  if (outside(b)) return "outside";
  if (!b.floorStanding) return null;
  const hit = barriers.find((w) => overlaps(w, b));
  return hit && (hit.kind === "door" ? "door" : "wall");
}

function name(p, b) {
  return `${p.rooms[b.room].name} · ${b.index + 1}号${labels[fittings.indexOf(b.kind)]}`;
}

export function inspectLayout(p, measure) {
  const { items, barriers } = placements(p, measure);
  const issues = [];
  const flagged = new Set();
  let total = 0;
  function report(code, boxes, message) {
    total++;
    for (const b of boxes) flagged.add(b);
    if (issues.length < 32) issues.push({ code, items: boxes, message });
  }
  const messages = {
    outside: "超出房间范围",
    door: "占用门洞两侧预留区",
    wall: "与墙或窗重叠",
  };
  for (const [i, b] of items.entries()) {
    const code = barrierIssue(b, barriers);
    if (code) report(code, [b], name(p, b) + messages[code]);
    if (!b.floorStanding) continue;
    for (let j = 0; j < i; j++) {
      const other = items[j];
      if (other.floorStanding && overlaps(b, other))
        report(
          "collision",
          [b, other],
          name(p, b) + "与" + name(p, other) + "重叠",
        );
    }
  }
  return { items, issues, total, flagged };
}

function candidates(b, obstacles) {
  const { left, top, w, d } = b.region;
  if (b.extentX * 2 > w || b.extentZ * 2 > d) return [];
  const result = [];
  for (let i = 0; i <= 16; i++) {
    const x = left + b.extentX + ((w - 2 * b.extentX) * i) / 16;
    for (let j = 0; j <= 16; j++) {
      const z = top + b.extentZ + ((d - 2 * b.extentZ) * j) / 16;
      const c = { ...b, x, z, distance: (x - b.x) ** 2 + (z - b.z) ** 2 };
      if (!obstacles.some((o) => overlaps(c, o))) result.push(c);
    }
  }
  return result.sort((a, b) => a.distance - b.distance);
}

function move(p, b, target) {
  const f = p.rooms[b.room].items[b.index];
  b.x = target.x;
  b.z = target.z;
  f.u = (b.x - b.region.left) / b.region.w;
  f.v = (b.z - b.region.top) / b.region.d;
}

// Two centred beds may fit only if both move. Minimise total squared
// displacement while preserving all other placements and dimensions.
function separatePair(p, b, partner, blockers) {
  const fixed = blockers.filter((o) => o !== partner);
  const left = candidates(b, fixed);
  const right = candidates(partner, fixed);
  let score = Infinity,
    pair;
  for (const first of left) {
    if (first.distance >= score) break;
    for (const second of right) {
      const cost = first.distance + second.distance;
      if (cost >= score) break;
      if (overlaps(first, second)) continue;
      score = cost;
      pair = [first, second];
      break;
    }
  }
  if (!pair) return 0;
  move(p, b, pair[0]);
  move(p, partner, pair[1]);
  return 2;
}

export function repairLayout(p, scope, measure) {
  const { items, barriers } = placements(p, measure);
  let moved = 0;
  for (const b of items) {
    if (scope !== "all" && String(b.room) !== scope) continue;
    const { left, top, w, d } = b.region;
    if (b.extentX * 2 > w || b.extentZ * 2 > d) continue;
    const nearby = (o) =>
      o.x + o.extentX >= left &&
      o.x - o.extentX <= left + w &&
      o.z + o.extentZ >= top &&
      o.z - o.extentZ <= top + d;
    const blockers = b.floorStanding
      ? [
          ...barriers.filter(nearby),
          ...items.filter((o) => o !== b && o.floorStanding && nearby(o)),
        ]
      : [];
    if (!outside(b) && !blockers.some((o) => overlaps(b, o))) continue;
    const [best] = candidates(b, blockers);
    if (best) {
      move(p, b, best);
      moved++;
      continue;
    }
    const partner = blockers.find(
      (o) => o.room === b.room && o.index > b.index && overlaps(b, o),
    );
    if (partner) moved += separatePair(p, b, partner, blockers);
  }
  return moved;
}
