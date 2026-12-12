// Positions are fractions of the source drawing; width is its full horizontal span in metres.
export const roomTypes = [
  "客厅",
  "卧室",
  "餐厅",
  "厨房",
  "卫生间",
  "书房",
  "玄关",
  "其他",
];
export const surfaces = ["oak", "walnut", "stone", "tile", "concrete"];
export const fittings = [
  "sofa",
  "coffee",
  "bed",
  "wardrobe",
  "dining",
  "desk",
  "counter",
  "sink",
  "wc",
  "plant",
  "rug",
  "lamp",
  "pendant",
  "track",
];
export const labels = [
  "沙发",
  "茶几",
  "床",
  "衣柜",
  "餐桌",
  "书桌",
  "橱柜",
  "洗手盆",
  "坐便器",
  "绿植",
  "地毯",
  "落地灯",
  "吊灯",
  "轨道灯",
];
const styles = [
  [
    "原木",
    /原木|日式|侘寂|自然|japandi/i,
    "#eee8db",
    "#c19b71",
    "#82947b",
    "oak",
    "warm",
    "soft",
  ],
  [
    "奶油",
    /奶油|法式|cream/i,
    "#fbebd7",
    "#dfc6aa",
    "#c59079",
    "oak",
    "warm",
    "soft",
  ],
  [
    "现代",
    /现代|极简|minimal/i,
    "#e7e6e1",
    "#aeaaa3",
    "#495354",
    "stone",
    "neutral",
    "linear",
  ],
  [
    "复古",
    /复古|中古|胡桃|mid.?century/i,
    "#ebd9bb",
    "#85644d",
    "#986345",
    "walnut",
    "warm",
    "soft",
  ],
  [
    "工业",
    /工业|水泥|industrial/i,
    "#c3c0b9",
    "#878783",
    "#586269",
    "concrete",
    "cool",
    "linear",
  ],
  [
    "北欧",
    /北欧|scandi/i,
    "#f2f1ea",
    "#d4bd96",
    "#7496a0",
    "oak",
    "neutral",
    "soft",
  ],
];
export const defaultStyle = Object.freeze({
  wall: "#eee8db",
  floor: "#c19b71",
  accent: "#82947b",
  surface: "oak",
  light: "warm",
  form: "soft",
  wallFinish: "paint",
});
export const room = (name, x, y, w, h) => ({
  name,
  x,
  y,
  w,
  h,
  style: {},
  items: [],
});
const wall = (x1, y1, x2, y2) => ({ x1, y1, x2, y2, kind: "wall" });
export function demo() {
  const p = {
    version: 1,
    name: "示例公寓",
    width: 10,
    aspect: 1.45,
    height: 2.7,
    source: null,
    style: { ...defaultStyle },
    walls: [
      [0.05, 0.06, 0.95, 0.06],
      [0.95, 0.06, 0.95, 0.94],
      [0.05, 0.94, 0.72, 0.94],
      [0.84, 0.94, 0.95, 0.94],
      [0.05, 0.06, 0.05, 0.94],
      [0.59, 0.06, 0.59, 0.39],
      [0.59, 0.52, 0.59, 0.94],
      [0.59, 0.58, 0.78, 0.58],
      [0.88, 0.58, 0.95, 0.58],
    ].map((v) => wall(...v)),
    rooms: [
      room("客厅", 0.05, 0.06, 0.54, 0.88),
      room("卧室", 0.59, 0.06, 0.36, 0.52),
      room("餐厅", 0.59, 0.58, 0.36, 0.36),
    ],
    history: [],
  };
  p.rooms.forEach(furnish);
  return p;
}
export function item(kind, u = 0.5, v = 0.5, angle = 0) {
  return { kind, u, v, angle };
}
export function furnish(r) {
  const layouts = {
    客厅: [
      ["rug", 0.48, 0.54],
      ["sofa", 0.48, 0.23],
      ["coffee", 0.48, 0.54],
      ["lamp", 0.84, 0.24],
      ["plant", 0.15, 0.8],
    ],
    卧室: [
      ["bed", 0.46, 0.43],
      ["wardrobe", 0.85, 0.66, 90],
    ],
    餐厅: [
      ["dining", 0.5, 0.48],
      ["plant", 0.15, 0.8],
    ],
    厨房: [
      ["counter", 0.5, 0.17],
      ["sink", 0.25, 0.65],
    ],
    卫生间: [
      ["wc", 0.73, 0.32],
      ["sink", 0.25, 0.63],
    ],
    书房: [
      ["desk", 0.54, 0.33],
      ["lamp", 0.15, 0.73],
    ],
    玄关: [["wardrobe", 0.5, 0.24]],
  };
  r.items = (layouts[r.name] || []).map((v) => item(...v));
}
const finite = (x, min, max) => Number.isFinite(x) && x >= min && x <= max;
const hex = (x) => typeof x === "string" && /^#[\da-f]{6}$/i.test(x);
export function validStyle(s, partial = false) {
  if (!s || typeof s !== "object" || Array.isArray(s)) return false;
  const checks = {
    wallFinish: (v) => ["paint", "panel", "brick", "fluted"].includes(v),
    wall: hex,
    floor: hex,
    accent: hex,
    surface: (v) => surfaces.includes(v),
    light: (v) => ["warm", "neutral", "cool"].includes(v),
    form: (v) => ["soft", "linear"].includes(v),
  };
  return (
    Object.keys(s).every((k) => Object.hasOwn(checks, k) && checks[k](s[k])) &&
    (partial ||
      Object.keys(defaultStyle).every((k) => k === "wallFinish" || k in s))
  );
}
export function validate(p) {
  const point = (v) => finite(v, 0, 1);
  const ok =
    p?.version === 1 &&
    typeof p.name === "string" &&
    p.name.length <= 180 &&
    finite(p.width, 1, 100) &&
    finite(p.aspect, 0.1, 10) &&
    finite(p.height, 1.5, 6) &&
    (p.source === null ||
      (typeof p.source === "string" &&
        p.source.length < 4000000 &&
        /^data:image\/jpeg;base64,[A-Za-z0-9+/=]+$/.test(p.source))) &&
    Array.isArray(p.walls) &&
    p.walls.length <= 800 &&
    p.walls.every(
      (w) =>
        w &&
        [w.x1, w.y1, w.x2, w.y2].every(point) &&
        Math.hypot(w.x2 - w.x1, w.y2 - w.y1) > 0.001 &&
        ["wall", "window", "door"].includes(w.kind),
    ) &&
    Array.isArray(p.rooms) &&
    p.rooms.length <= 60 &&
    p.rooms.every(
      (r) =>
        r &&
        typeof r.name === "string" &&
        r.name.length > 0 &&
        r.name.length <= 40 &&
        [r.x, r.y].every(point) &&
        [r.w, r.h].every((v) => finite(v, 0.015, 1)) &&
        r.x + r.w <= 1.00001 &&
        r.y + r.h <= 1.00001 &&
        validStyle(r.style, true) &&
        Array.isArray(r.items) &&
        r.items.length <= 30 &&
        r.items.every(
          (i) =>
            i &&
            fittings.includes(i.kind) &&
            point(i.u) &&
            point(i.v) &&
            finite(i.angle, -360, 360),
        ),
    ) &&
    validStyle(p.style) &&
    Array.isArray(p.history) &&
    p.history.length <= 40 &&
    p.history.every((t) => typeof t === "string" && t.length <= 2000);
  if (!ok) throw Error("设计数据不符合格式或超出范围，已保留原方案。");
  return p;
}
function mixColor(base, sample, weight) {
  const parts = [1, 3, 5].map((i) => {
    const start = parseInt(base.slice(i, i + 2), 16);
    const end = parseInt(sample.slice(i, i + 2), 16);
    return Math.round(start + (end - start) * weight)
      .toString(16)
      .padStart(2, "0");
  });
  return "#" + parts.join("");
}

export function design(p, text, scope, palette, weight = 1) {
  const targets = scope === "all" ? p.rooms : [p.rooms[Number(scope)]];
  const style = scope === "all" ? p.style : targets[0].style;
  const changes = {};
  const notes = [];
  const preset = styles.find((s) => s[1].test(text));
  if (preset) {
    const [name, , wall, floor, accent, surface, light, form] = preset;
    Object.assign(changes, { wall, floor, accent, surface, light, form });
    changes.wallFinish =
      { 原木: "fluted", 奶油: "panel", 复古: "panel", 工业: "brick" }[name] ||
      "paint";
    notes.push(name + "风格");
  }
  if (palette) {
    for (const key of ["wall", "floor", "accent"]) {
      const base = changes[key] ?? style[key] ?? p.style[key];
      changes[key] = mixColor(base, palette[key], weight);
    }
    notes.push("参考配色 " + Math.round(weight * 100) + "%");
  }
  if (/暖光|暖灯/.test(text)) changes.light = "warm";
  if (/冷光|冷灯/.test(text)) changes.light = "cool";
  if (/中性光/.test(text)) changes.light = "neutral";
  if (/瓷砖/.test(text)) changes.surface = "tile";
  if (/木地板/.test(text)) changes.surface = "oak";
  if (/胡桃木地板/.test(text)) changes.surface = "walnut";
  if (/砖墙/.test(text)) changes.wallFinish = "brick";
  if (/格栅墙/.test(text)) changes.wallFinish = "fluted";
  if (/护墙板/.test(text)) changes.wallFinish = "panel";
  if (/乳胶漆|纯色墙/.test(text)) changes.wallFinish = "paint";
  if (/大理石|石材/.test(text)) changes.surface = "stone";
  const colors = {
    白: "#f3efe6",
    绿: "#849580",
    蓝: "#678698",
    灰: "#a8aaa6",
    黑: "#434947",
    米: "#e6d7ba",
    粉: "#d6a69c",
  };
  for (const [name, color] of Object.entries(colors)) {
    if (new RegExp(name + "色?墙|墙.{0,4}" + name).test(text))
      changes.wall = color;
    if (new RegExp(name + "色?沙发|沙发.{0,4}" + name).test(text))
      changes.accent = color;
  }
  Object.assign(style, changes);
  // A whole-home instruction replaces the same local properties, preserving unrelated overrides.
  if (scope === "all")
    for (const r of targets)
      for (const k of Object.keys(changes)) delete r.style[k];
  for (const [i, label] of labels.entries()) {
    const remove = new RegExp("(?:去掉|移除|删除|不要).{0,3}" + label).test(
      text,
    );
    const add = new RegExp("(?:添加|增加|加|放|添).{0,5}" + label).test(text);
    if (!remove && !add) continue;
    for (const r of targets) {
      if (remove) r.items = r.items.filter((f) => f.kind !== fittings[i]);
      else if (!r.items.some((f) => f.kind === fittings[i]))
        r.items.push(item(fittings[i], 0.72, 0.73));
    }
    notes.push((remove ? "移除" : "添加") + label);
  }
  if (!Object.keys(changes).length && !notes.length)
    throw Error(
      "本地模式未识别这条要求。可指定原木、奶油、现代、复古、工业、北欧风格，或切换视觉模型处理自由描述。",
    );
  return [
    ...notes,
    ...Object.keys(changes).map(
      (k) =>
        ({
          wallFinish: "墙面做法",
          wall: "墙色",
          floor: "地色",
          accent: "软装色",
          surface: "地材",
          light: "光色",
          form: "家具线型",
        })[k],
    ),
  ].join("、");
}
