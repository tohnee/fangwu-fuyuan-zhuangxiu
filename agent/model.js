// Positions are fractions of the source drawing; width is its full horizontal span in metres.
export const roomTypes = [
  "客厅",
  "卧室",
  "餐厅",
  "厨房",
  "卫生间",
  "书房",
  "玄关",
  "走廊",
  "其他",
];
export const surfaces = [
  "oak",
  "walnut",
  "stone",
  "tile",
  "concrete",
  "terracotta",
  "parquet",
  "slate",
];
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
    "托斯卡纳",
    /托斯卡纳|托斯坎|tuscan/i,
    "#eed2a1",
    "#b86b46",
    "#65744c",
    "terracotta",
    "warm",
    "soft",
    "paint",
  ],
  [
    "美式",
    /美式|美国乡村|american/i,
    "#e4e7ea",
    "#906548",
    "#354f6c",
    "walnut",
    "neutral",
    "soft",
    "panel",
  ],
  [
    "法国庄园",
    /法国庄园|法式庄园|法式乡村|french (manor|country|chateau)/i,
    "#fff3dc",
    "#d2af81",
    "#809b9c",
    "parquet",
    "warm",
    "soft",
    "panel",
  ],
  [
    "徽派",
    /徽派|徽州|huizhou/i,
    "#f5f4ed",
    "#727a7a",
    "#465751",
    "slate",
    "neutral",
    "linear",
    "paint",
  ],
  [
    "中国风",
    /中国风|中式|东方古典|chinese/i,
    "#f0e0bc",
    "#95633f",
    "#973e32",
    "walnut",
    "warm",
    "linear",
    "paint",
  ],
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
export const presets = styles.map(
  ([name, pattern, wall, floor, accent, surface, light, form, finish]) => ({
    name,
    pattern,
    values: Object.freeze({
      preset: name,
      wall,
      floor,
      accent,
      surface,
      light,
      form,
      wallFinish:
        finish ||
        { 原木: "fluted", 奶油: "panel", 复古: "panel", 工业: "brick" }[name] ||
        "paint",
    }),
  }),
);
export const defaultStyle = presets.find((s) => s.name === "原木").values;

export const zonesOf = (r) => r.parts ?? [r];
export const areaOf = (r) => zonesOf(r).reduce((sum, z) => sum + z.w * z.h, 0);
export const contains = (r, x, y, pad = 0) =>
  zonesOf(r).some(
    (z) =>
      x >= z.x - pad &&
      x <= z.x + z.w + pad &&
      y >= z.y - pad &&
      y <= z.y + z.h + pad,
  );
function validParts(r) {
  if (r.parts === undefined) return true;
  return (
    Array.isArray(r.parts) &&
    r.parts.length > 0 &&
    r.parts.length <= 64 &&
    r.parts.every(
      (z, i, parts) =>
        z &&
        finite(z.x, r.x, r.x + r.w) &&
        finite(z.y, r.y, r.y + r.h) &&
        finite(z.w, 1e-8, 1) &&
        finite(z.h, 1e-8, 1) &&
        z.x + z.w <= r.x + r.w + 1e-7 &&
        z.y + z.h <= r.y + r.h + 1e-7 &&
        parts
          .slice(0, i)
          .every(
            (other) =>
              other.x + other.w <= z.x + 1e-9 ||
              z.x + z.w <= other.x + 1e-9 ||
              other.y + other.h <= z.y + 1e-9 ||
              z.y + z.h <= other.y + 1e-9,
          ),
    )
  );
}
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
      [0.05, 0.06, 0.05, 0.24],
      [0.05, 0.56, 0.05, 0.94],
      [0.59, 0.06, 0.59, 0.39],
      [0.59, 0.52, 0.59, 0.94],
      [0.59, 0.58, 0.78, 0.58],
      [0.88, 0.58, 0.95, 0.58],
    ]
      .map((v) => wall(...v))
      .concat([
        { ...wall(0.05, 0.24, 0.05, 0.56), kind: "window" },
        { ...wall(0.72, 0.94, 0.84, 0.94), kind: "door" },
        { ...wall(0.59, 0.39, 0.59, 0.52), kind: "door" },
        { ...wall(0.78, 0.58, 0.88, 0.58), kind: "door" },
      ]),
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
export function usageOf(name) {
  for (const [pattern, usage] of [
    [/主卧|次卧|卧室|儿童房|客房|老人房|bedroom/i, "卧室"],
    [/厨房|西厨|中厨|kitchen/i, "厨房"],
    [/卫浴|卫生间|主卫|客卫|厕所|浴室|bathroom/i, "卫生间"],
    [/客厅|起居|客餐厅|living/i, "客厅"],
    [/餐厅|dining/i, "餐厅"],
    [/书房|办公室|study/i, "书房"],
    [/走道|走廊|过道|corridor/i, "走廊"],
    [/玄关|门厅|入户/i, "玄关"],
  ])
    if (pattern.test(name)) return usage;
  return "其他";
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
    走廊: [["track", 0.5, 0.5]],
  };
  r.items = (layouts[usageOf(r.name)] || []).map((v) => item(...v));
}
const finite = (x, min, max) => Number.isFinite(x) && x >= min && x <= max;
const hex = (x) => typeof x === "string" && /^#[\da-f]{6}$/i.test(x);
export function validStyle(s, partial = false) {
  if (!s || typeof s !== "object" || Array.isArray(s)) return false;
  const checks = {
    preset: (v) => presets.some((s) => s.name === v),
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
      Object.keys(defaultStyle).every(
        (k) => k === "wallFinish" || k === "preset" || k in s,
      ))
  );
}
export function validate(p) {
  const point = (v) => finite(v, 0, 1);
  const ok =
    p?.version === 1 &&
    (p.estimatedScale === undefined || typeof p.estimatedScale === "boolean") &&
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
        (w.inferred === undefined || typeof w.inferred === "boolean") &&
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
        validParts(r) &&
        (r.inferred === undefined || typeof r.inferred === "boolean") &&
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
  const preset = presets.find((s) => s.pattern.test(text));
  if (preset) {
    Object.assign(changes, preset.values);
    notes.push(preset.name + "风格");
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
  if (/陶砖|赤陶/.test(text)) changes.surface = "terracotta";
  if (/青砖|青石/.test(text)) changes.surface = "slate";
  if (/瓷砖/.test(text)) changes.surface = "tile";
  if (/木地板/.test(text)) changes.surface = "oak";
  if (/胡桃木地板/.test(text)) changes.surface = "walnut";
  if (/人字拼|鱼骨拼/.test(text)) changes.surface = "parquet";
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
      "本地模式未识别这条要求。可直接选择风格，或切换视觉模型处理自由描述。",
    );
  return [
    ...notes,
    ...Object.keys(changes)
      .filter((k) => k !== "preset")
      .map(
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
