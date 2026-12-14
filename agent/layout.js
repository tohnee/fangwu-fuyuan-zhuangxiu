import {
  fittings,
  labels,
  areaOf,
  furnish,
  item,
  usageOf,
  zonesOf,
} from "./model.js";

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
      parts: r.parts?.map((z) => ({
        left: z.x * p.width,
        top: z.y * depth,
        right: (z.x + z.w) * p.width,
        bottom: (z.y + z.h) * depth,
      })),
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
  if (r.parts) {
    // Conservative for rotated pieces. Compare the complete footprint
    // with the union of disjoint zones rather than just its four corners.
    const covered = r.parts.reduce(
      (area, z) =>
        area +
        Math.max(
          0,
          Math.min(z.right, b.x + b.extentX) -
            Math.max(z.left, b.x - b.extentX),
        ) *
          Math.max(
            0,
            Math.min(z.bottom, b.z + b.extentZ) -
              Math.max(z.top, b.z - b.extentZ),
          ),
      0,
    );
    return covered < 4 * b.extentX * b.extentZ - 1e-7;
  }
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
      if (!outside(c) && !obstacles.some((o) => overlaps(c, o))) result.push(c);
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

// Only classify unnamed zones on a new import. Retain explicit names
// (including labels such as 主卧) returned by the optional vision engine.
export function suggestUses(p) {
  const sorted = [...p.rooms].sort((a, b) => areaOf(b) - areaOf(a));
  const anonymous = (r) =>
    /^(?:房间|未命名|未知|其他|room|空间|区域)\s*\d*$/i.test(r.name);
  const known = new Set(
    sorted.filter((r) => !anonymous(r)).map((r) => usageOf(r.name)),
  );
  const assign = (r, name) => {
    r.name = name;
    r.inferred = true;
    known.add(name);
  };
  const rest = [];
  for (const r of sorted) {
    if (!anonymous(r)) continue;
    const ratio = (r.w * p.aspect) / r.h;
    if (Math.max(ratio, 1 / ratio) > 3.2) assign(r, "走廊");
    else rest.push(r);
  }
  if (rest.length && !known.has("客厅")) assign(rest.shift(), "客厅");
  if (rest.length >= 2 && !known.has("卫生间")) assign(rest.pop(), "卫生间");
  if (rest.length >= 2 && !known.has("厨房")) assign(rest.pop(), "厨房");
  for (const r of rest) {
    const usage = ["卧室", "餐厅", "书房"].find((n) => !known.has(n));
    assign(r, usage || "卧室");
  }
}

function propose(r, p) {
  furnish(r);
  const type = usageOf(r.name);
  if (type === "餐厅") r.items.push(item("pendant", 0.5, 0.48));
  if (type === "客厅" || type === "厨房" || type === "书房")
    r.items.push(item("track", 0.5, 0.35));
  // Use the largest rectangle as a starting point in an irregular room.
  const zone = zonesOf(r).reduce((a, b) => (a.w * a.h >= b.w * b.h ? a : b));
  const tall = zone.h > zone.w * p.aspect * 1.2;
  for (const f of r.items) {
    if (tall) {
      [f.u, f.v] = [f.v, 1 - f.u];
      f.angle += 90;
    }
    f.u = (zone.x + f.u * zone.w - r.x) / r.w;
    f.v = (zone.y + f.v * zone.h - r.y) / r.h;
  }
}

// Only place newly proposed items. Existing furniture in other rooms
// acts as a fixed obstacle and is never removed or moved by this routine.
export function stageRooms(p, indices, measure) {
  const targets = new Set(indices);
  for (const i of targets) propose(p.rooms[i], p);
  const { items, barriers } = placements(p, measure);
  const placed = items.filter((b) => !targets.has(b.room) && b.floorStanding);
  const omitted = new Set();
  for (const b of items) {
    if (!targets.has(b.room)) continue;
    const r = p.rooms[b.room],
      f = r.items[b.index];
    const size = measure(f.kind, { ...p.style, ...r.style });
    const { left, top, w, d } = b.region;
    const nearby = (o) =>
      o.x + o.extentX >= left &&
      o.x - o.extentX <= left + w &&
      o.z + o.extentZ >= top &&
      o.z - o.extentZ <= top + d;
    const obstacles = b.floorStanding
      ? [...barriers.filter(nearby), ...placed.filter(nearby)]
      : barriers.filter((o) => o.kind !== "door" && nearby(o));
    let target;
    if (size.height === undefined || size.height <= p.height) {
      for (const delta of [0, 90]) {
        const c =
          delta === 0
            ? b
            : {
                ...b,
                ...rectangle(
                  b.x,
                  b.z,
                  size.width,
                  size.depth,
                  ((f.angle + delta) * Math.PI) / 180,
                ),
              };
        target =
          !outside(c) && !obstacles.some((o) => overlaps(o, c))
            ? c
            : candidates(c, obstacles)[0];
        if (target) {
          f.angle += delta;
          move(p, b, target);
          if (b.floorStanding) placed.push(target);
          break;
        }
      }
    }
    if (!target) omitted.add(f);
  }
  for (const i of targets)
    p.rooms[i].items = p.rooms[i].items.filter((f) => !omitted.has(f));
  return omitted.size;
}
