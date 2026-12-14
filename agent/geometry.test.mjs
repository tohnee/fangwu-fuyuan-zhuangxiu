import test from "node:test";
import assert from "node:assert/strict";

import { reconstruct } from "./reconstruct.js";
import { calibratedWidth, drawSegment, faceSpans } from "./plan.js";
import {
  inspectLayout,
  repairLayout,
  stageRooms,
  suggestUses,
} from "./layout.js";
import {
  areaOf,
  contains,
  defaultStyle,
  design,
  item,
  presets,
  room,
  validate,
} from "./model.js";

const page = { w: 600, h: 400 };
const wall = { kind: "wall", x1: 0, y1: 0, x2: 1, y2: 0 };
const start = { x: 0, y: 0 };

test("vertical and diagonal scale use the drawing aspect ratio", () => {
  assert.equal(calibratedWidth(2, start, { x: 0, y: 0.6 }, 3), 10);
  assert.equal(calibratedWidth(2, start, { x: 0.4, y: 0.6 }, 5), 10);
  assert.throws(() => calibratedWidth(1, start, start, 3));
  assert.throws(() => calibratedWidth(1, start, { x: 0.2, y: 0 }, 0));
  assert.throws(() => calibratedWidth(1, start, { x: 0.2, y: 0 }, NaN));
});

test("reverse clicks split a wall and preserve its endpoints", () => {
  const segments = [wall];
  drawSegment(segments, "door", { x: 0.6, y: 0.004 }, { x: 0.4, y: 0 }, page);
  assert.deepEqual(segments, [
    { ...wall, x2: 0.4 },
    { ...wall, kind: "door", x1: 0.4, x2: 0.6 },
    { ...wall, x1: 0.6 },
  ]);
  const saved = structuredClone(segments);
  assert.throws(() =>
    drawSegment(segments, "window", { x: 0.36, y: 0 }, { x: 0.52, y: 0 }, page),
  );
  assert.deepEqual(segments, saved);
});

test("an inclined wall accepts an opening to the end and an empty gap remains drawable", () => {
  const segments = [{ ...wall, y2: 1 }];
  drawSegment(segments, "window", { x: 0.6, y: 0.6 }, { x: 1, y: 1 }, page);
  assert.equal(segments.length, 2);
  assert.equal(segments[1].kind, "window");
  assert.equal(segments[0].x2, segments[1].x1);
  assert.equal(segments[0].y2, segments[1].y1);
  drawSegment(segments, "door", { x: 0, y: 1 }, { x: 0.2, y: 1 }, page);
  assert.equal(segments[2].kind, "door");
});

function plan(...items) {
  const area = room("客厅", 0, 0, 1, 1);
  area.items = items;
  return {
    version: 1,
    name: "test",
    width: 10,
    height: 2.7,
    aspect: 1,
    source: null,
    style: { ...defaultStyle },
    rooms: [area],
    walls: [],
    history: [],
  };
}

const measure = () => ({ width: 2, depth: 0.5 });
const codes = (p) => inspectLayout(p, measure).issues.map((i) => i.code);

test("separating axes distinguish nearby diagonal pieces from an actual crossing", () => {
  const p = plan(item("sofa", 0.5, 0.5, 45), item("desk", 0.55, 0.55, 45));
  assert.deepEqual(codes(p), []);
  p.rooms[0].items[1].angle = -45;
  assert.deepEqual(codes(p), ["collision"]);
});

test("a rug or ceiling light can share the area below furniture", () => {
  const p = plan(...["rug", "bed", "pendant", "track"].map((k) => item(k)));
  assert.deepEqual(codes(p), []);
  assert.equal(repairLayout(p, "all", measure), 0);
});

test("door reserves an approach on either side and avoids false reports at a distant wall", () => {
  const p = plan(item("desk", 0.5, 0.44));
  p.walls = [wall, { ...wall, kind: "door", y1: 0.5, y2: 0.5 }];
  assert.deepEqual(codes(p), ["door"]);
  p.rooms[0].items[0].v = 0.56;
  assert.deepEqual(codes(p), ["door"]);
  assert.equal(repairLayout(p, "all", measure), 1);
  assert.deepEqual(codes(p), []);
  p.rooms[0].items[0].v = 0.03;
  assert.deepEqual(codes(p), ["wall"]);
});

test("moving a collision in one room leaves other rooms and architecture alone", () => {
  const p = plan(item("sofa"), item("desk"));
  p.rooms[0].w = 0.5;
  p.rooms.push({
    ...room("餐厅", 0.5, 0, 0.5, 1),
    items: [item("desk"), item("desk")],
  });
  p.walls.push(wall);
  const before = structuredClone(p);
  assert.deepEqual(codes(p), ["collision", "collision"]);
  assert.equal(repairLayout(p, "0", measure), 1);
  assert.deepEqual(codes(p), ["collision"]);
  assert.deepEqual(before.rooms[1], p.rooms[1]);
  assert.deepEqual(before.walls, p.walls);
  assert.equal(repairLayout(p, "0", measure), 0);
});

test("an oversized piece is reported and preserved instead of resized", () => {
  const p = plan(item("sofa"));
  p.width = 1;
  const before = structuredClone(p);
  assert.deepEqual(codes(p), ["outside"]);
  assert.equal(repairLayout(p, "all", measure), 0);
  assert.deepEqual(p, before);
});

test("selected-room colour blending respects explicit paint and preserves legacy files", () => {
  const p = plan();
  delete p.style.wallFinish;
  p.style.floor = "#000000";
  validate(p);
  design(
    p,
    "白墙",
    "0",
    { wall: "#111111", floor: "#ffffff", accent: "#000000" },
    0.5,
  );
  assert.equal(p.rooms[0].style.floor, "#808080");
  assert.equal(p.rooms[0].style.wall, "#f3efe6");
  assert.equal(p.style.floor, "#000000");
  validate(p);
});

test("a pair can move together when neither centred piece can move alone", () => {
  const p = plan(item("bed"), item("bed"));
  p.width = 4.2;
  const size = () => ({ width: 2, depth: 3 });
  assert.equal(repairLayout(p, "all", size), 2);
  assert.equal(inspectLayout(p, size).total, 0);
});

const run = (vertical, pos, start, end, thickness = 5) => ({
  vertical,
  pos,
  start,
  end,
  thickness,
});
const H = (...args) => run(false, ...args);
const V = (...args) => run(true, ...args);
const outline = [
  H(0.08, 0.05, 0.95),
  H(0.92, 0.05, 0.95),
  V(0.05, 0.08, 0.92),
  V(0.95, 0.08, 0.92),
];

test("door gaps become openings, with a corridor preserved on a landscape plan", () => {
  const dividers = [0.43, 0.51].flatMap((x) => [
    V(x, 0.08, 0.39),
    V(x, 0.55, 0.92),
  ]);
  const result = reconstruct([...outline, ...dividers], 600, 400);
  assert.equal(result.rooms.length, 3);
  assert.equal(
    result.walls.filter((w) => w.kind === "door" && w.inferred).length,
    2,
  );
  const p = { ...plan(), ...result, aspect: 1.5 };
  suggestUses(p);
  validate(p);
  assert.equal(p.rooms[1].name, "走廊");
  assert.deepEqual(
    p.rooms.map((r) => r.name).sort(),
    ["客厅", "卧室", "走廊"].sort(),
  );
});

test("separated buildings and a blank drawing get no invented connection", () => {
  assert.deepEqual(reconstruct([], 600, 400), { walls: [], rooms: [] });
  const result = reconstruct(
    [
      ...[0.08, 0.92].flatMap((y) => [H(y, 0.05, 0.45), H(y, 0.55, 0.95)]),
      ...[0.05, 0.45, 0.55, 0.95].map((x) => V(x, 0.08, 0.92)),
    ],
    600,
    400,
  );
  assert.equal(result.rooms.length, 2);
  assert.equal(result.walls.length, 8);
  assert(result.walls.every((w) => w.kind === "wall"));
});

test("a wider exterior gap is labelled as a provisional window", () => {
  const result = reconstruct(
    [...outline.slice(1), H(0.08, 0.05, 0.4), H(0.08, 0.59, 0.95)],
    800,
    600,
  );
  assert.equal(result.rooms.length, 1);
  assert.deepEqual(
    result.walls.find((w) => w.inferred),
    { x1: 0.4, y1: 0.08, x2: 0.59, y2: 0.08, kind: "window", inferred: true },
  );
});

test("the empty notch of an L-shaped room is absent from the area and placement bounds", () => {
  const result = reconstruct(
    [
      H(0.1, 0.1, 0.4),
      V(0.4, 0.1, 0.6),
      H(0.6, 0.4, 0.9),
      V(0.9, 0.6, 0.9),
      H(0.9, 0.1, 0.9),
      V(0.1, 0.1, 0.9),
    ],
    500,
    500,
  );
  assert.equal(result.rooms.length, 1);
  const r = result.rooms[0],
    p = { ...plan(), ...result };
  assert.equal(r.parts.length, 2);
  assert(Math.abs(areaOf(r) - 0.39) < 1e-7);
  assert(!contains(r, 0.75, 0.35));
  assert(contains(r, 0.25, 0.35));
  r.items = [item("desk", 0.8, 0.3)];
  validate(p);
  assert.deepEqual(codes(p), ["outside"]);
  assert.equal(repairLayout(p, "all", measure), 1);
  assert.deepEqual(codes(p), []);
  r.parts.push({ ...r.parts[0] });
  assert.throws(() => validate(p));
});

test("a rotated piece spanning an L notch is flagged even if its centre is inside", () => {
  const p = plan(item("desk", 0.48, 0.45, 45));
  p.rooms[0].parts = [
    { x: 0, y: 0, w: 0.5, h: 0.5 },
    { x: 0, y: 0.5, w: 1, h: 0.5 },
  ];
  assert.deepEqual(codes(p), ["outside"]);
});

test("short fine furniture strokes do not form phantom rooms inside thick walls", () => {
  const cabinet = [
    H(0.3, 0.2, 0.4, 1),
    H(0.55, 0.2, 0.4, 1),
    V(0.2, 0.3, 0.55, 1),
    V(0.4, 0.3, 0.55, 1),
  ];
  const result = reconstruct([...outline, ...cabinet], 500, 500);
  assert.equal(result.rooms.length, 1);
  assert.equal(result.walls.length, 4);
});

test("new staging keeps explicit names and existing rooms, skips oversized proposals", () => {
  const p = plan(item("desk"));
  p.rooms[0].w = 0.5;
  const untouched = structuredClone(p.rooms[0]);
  p.rooms.push(
    room("主卧", 0.5, 0, 0.5, 0.7),
    room("房间 2", 0.5, 0.7, 0.06, 0.06),
  );
  suggestUses(p);
  assert.equal(p.rooms[1].name, "主卧");
  assert.equal(p.rooms[1].inferred, undefined);
  assert(p.rooms[2].inferred);
  assert(stageRooms(p, [1, 2], measure) > 0);
  assert.equal(p.rooms[1].items[0].kind, "bed");
  assert.equal(p.rooms[2].items.length, 0);
  assert.deepEqual(p.rooms[0], untouched);
  validate(p);
  assert.deepEqual(codes(p), []);
});

test("staging can rotate a long cabinet and avoid an entrance without changing walls", () => {
  const p = plan();
  p.rooms = [room("玄关", 0.4, 0, 0.12, 0.5)];
  p.walls = [{ ...wall, kind: "door", y1: 0.12, y2: 0.12 }];
  const original = structuredClone(p.walls);
  assert.equal(stageRooms(p, [0], measure), 0);
  assert.equal(p.rooms[0].items[0].angle, 90);
  assert.deepEqual(codes(p), []);
  assert.deepEqual(original, p.walls);
});

test("all presets round-trip and named style aliases beat general colour and material matches", () => {
  const p = plan(item("sofa"));
  delete p.style.preset;
  validate(p);
  assert.equal(presets.length, 11);
  const before = structuredClone(p);
  for (const { name, values } of presets) {
    design(p, name, "0", null);
    assert.deepEqual(p.rooms[0].style, values);
    assert.deepEqual(validate(JSON.parse(JSON.stringify(p))), p);
    assert.deepEqual(p.style, before.style);
    assert.deepEqual(p.rooms[0].items, before.rooms[0].items);
  }
  design(p, "法式庄园，白墙", "all", null);
  assert.equal(p.style.preset, "法国庄园");
  assert.equal(p.style.surface, "parquet");
  assert.equal(p.style.wall, "#f3efe6");
  assert.deepEqual(p.rooms[0].style, {});
  design(p, "新中式，胡桃木地板", "all", null);
  assert.equal(p.style.preset, "中国风");
  design(p, "把墙刷成灰色", "all", null);
  assert.equal(p.style.preset, "中国风");
  p.style.preset = "missing";
  assert.throws(() => validate(p));
});

test("local finishes only split their own side of a shared wall", () => {
  const base = { wall: "white" },
    local = { wall: "red" };
  const zones = [
    { left: 1, right: 3, top: 2, bottom: 4, style: local },
    { left: 3, right: 5, top: 2, bottom: 4, style: local },
    { left: 5, right: 6, top: 7, bottom: 9, style: local },
  ];
  assert.deepEqual(faceSpans(zones, 3, 2, 1, 0, 6, -0.08, base), [
    { lo: -3, hi: 3, style: base },
  ]);
  assert.deepEqual(faceSpans(zones, 3, 2, 1, 0, 6, 0.08, base), [
    { lo: -3, hi: -2, style: base },
    { lo: -2, hi: 2, style: local },
    { lo: 2, hi: 3, style: base },
  ]);
  assert.deepEqual(faceSpans(zones, 5, 3, 0, 1, 2, 0.08, base), [
    { lo: -1, hi: 1, style: local },
  ]);
});
