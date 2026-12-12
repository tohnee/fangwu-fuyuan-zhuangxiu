import test from "node:test";
import assert from "node:assert/strict";

import { calibratedWidth, drawSegment } from "./plan.js";
import { inspectLayout, repairLayout } from "./layout.js";
import { defaultStyle, design, item, room, validate } from "./model.js";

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
