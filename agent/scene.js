import * as THREE from "three";
import { zonesOf, contains } from "./model.js";
import { faceSpans } from "./plan.js";
import { WALL_DEPTH } from "./layout.js";
import { GLTFExporter } from "three/examples/jsm/exporters/GLTFExporter.js";
import { OrbitControls } from "three/examples/jsm/controls/OrbitControls.js";
import { RoundedBoxGeometry } from "three/examples/jsm/geometries/RoundedBoxGeometry.js";

const finishes = {
  托斯卡纳: {
    wood: "#70462b",
    metal: "#423b31",
    trim: "#864e30",
    linen: "#f3d590",
    arch: true,
  },
  美式: {
    wood: "#654437",
    metal: "#ae8247",
    trim: "#fff9ee",
    linen: "#f9f5e6",
    panel: true,
  },
  法国庄园: {
    wood: "#a57851",
    metal: "#b08a46",
    trim: "#ddc49a",
    linen: "#fff4dc",
    panel: true,
    classic: true,
  },
  徽派: {
    wood: "#453931",
    metal: "#2c3231",
    trim: "#393936",
    linen: "#e0decb",
    timber: true,
  },
  中国风: {
    wood: "#63321d",
    metal: "#c19b54",
    trim: "#612f1d",
    linen: "#e7bf7c",
    timber: true,
    lacquer: true,
  },
};
const finishOf = (style) => finishes[style.preset] || {};
function floorMap(style) {
  const c = document.createElement("canvas");
  c.width = c.height = 256;
  const g = c.getContext("2d");
  g.fillStyle = style.floor;
  g.fillRect(0, 0, 256, 256);
  g.lineWidth = 1;
  const line = (x, y, a, b) => {
    g.beginPath();
    g.moveTo(x, y);
    g.lineTo(a, b);
    g.stroke();
  };
  if (style.surface === "terracotta" || style.surface === "slate") {
    const clay = style.surface === "terracotta",
      size = clay ? 64 : 32;
    g.strokeStyle = clay ? "#ead1aa99" : "#d8d5c599";
    g.lineWidth = clay ? 3 : 1.5;
    for (let row = 0; row < 256 / size; row++)
      for (let col = -1; col < 4; col++) {
        const x = col * 64 + (clay ? 0 : (row % 2) * 32),
          y = row * size;
        g.fillStyle = (row * 7 + col * 3) % 4 < 2 ? "#39220b13" : "#ffe7bf13";
        g.fillRect(x, y, 64, size);
        g.strokeRect(x, y, 64, size);
        if (clay) {
          g.fillStyle = "#633b24aa";
          g.beginPath();
          g.moveTo(x - 6, y);
          g.lineTo(x, y - 6);
          g.lineTo(x + 6, y);
          g.lineTo(x, y + 6);
          g.fill();
        }
      }
  } else if (style.surface === "parquet") {
    // Mirrored diagonal boards meet in uninterrupted chevron bands.
    for (let col = 0; col < 4; col++) {
      const x = col * 64,
        dy = col % 2 ? -64 : 64;
      for (let y = -64; y < 320; y += 16) {
        g.beginPath();
        g.moveTo(x, y);
        g.lineTo(x + 64, y + dy);
        g.lineTo(x + 64, y + dy + 16);
        g.lineTo(x, y + 16);
        g.closePath();
        g.fillStyle = (y / 16 + col) % 2 === 0 ? "#ffffff19" : "#76461316";
        g.fill();
        g.strokeStyle = "#6a42114d";
        g.stroke();
      }
    }
  } else if (["walnut", "oak"].includes(style.surface)) {
    for (let j = 0; j < 8; j++) {
      g.strokeStyle = "rgba(52,38,24,.28)";
      line(0, j * 32, 256, j * 32);
      line(j % 2 ? 65 : 180, j * 32, j % 2 ? 65 : 180, (j + 1) * 32);
      g.strokeStyle = "rgba(60,42,26,.10)";
      for (let i = 0; i < 4; i++) {
        g.beginPath();
        g.moveTo(0, j * 32 + 5 + i * 6);
        g.bezierCurveTo(
          75,
          j * 32 + 2 + i * 6,
          180,
          j * 32 + 11 + i * 6,
          256,
          j * 32 + 5 + i * 6,
        );
        g.stroke();
      }
    }
  } else if (style.surface === "tile") {
    g.strokeStyle = "#ffffff85";
    g.lineWidth = 3;
    g.strokeRect(0, 0, 256, 256);
    line(128, 0, 128, 256);
    line(0, 128, 256, 128);
  } else if (style.surface === "stone") {
    g.strokeStyle = "#ffffff75";
    for (let k = -2; k < 4; k++) {
      g.beginPath();
      g.moveTo(k * 90, 0);
      g.bezierCurveTo(k * 90 + 120, 90, k * 90 + 10, 125, k * 90 + 180, 256);
      g.stroke();
    }
  } else if (style.surface === "concrete") {
    g.fillStyle = "#55555521";
    for (let i = 0; i < 2200; i++)
      g.fillRect((i * 7919) % 256, (i * i * 37 + i * 13) % 257, 1, 1);
  }
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}
function article(kind, s) {
  const group = new THREE.Group(),
    look = finishOf(s),
    wood = look.wood ?? (s.surface === "walnut" ? "#674b39" : "#ba956c"),
    linen = look.linen ?? s.wall,
    metal = look.metal ?? "#46443d",
    fabric = s.accent,
    soft = s.form === "soft";
  function block(x, z, y, w, d, h, color, rounded = false) {
    const geo =
      rounded && soft
        ? new RoundedBoxGeometry(w, h, d, 2, Math.min(w, h, d) * 0.22)
        : new THREE.BoxGeometry(w, h, d);
    const m = new THREE.Mesh(
      geo,
      new THREE.MeshStandardMaterial({ color, roughness: 0.82 }),
    );
    m.position.set(x, y + h / 2, z);
    group.add(m);
    return m;
  }
  function round(x, z, y, rt, rb, h, color) {
    const m = new THREE.Mesh(
      new THREE.CylinderGeometry(rt, rb, h, 24),
      new THREE.MeshStandardMaterial({ color }),
    );
    m.position.set(x, y + h / 2, z);
    group.add(m);
    return m;
  }
  function table(w, d, h) {
    block(0, 0, h, w, d, 0.08, wood, true);
    for (const x of [-1, 1])
      for (const z of [-1, 1])
        if (look.classic) {
          round(x * w * 0.38, z * d * 0.35, 0, 0.055, 0.024, h, wood);
          round(x * w * 0.38, z * d * 0.35, h - 0.12, 0.07, 0.07, 0.055, metal);
        } else
          block(
            x * w * 0.38,
            z * d * 0.35,
            0,
            0.07,
            0.07,
            h,
            look.wood || metal,
          );
    if (look.timber) {
      block(0, 0, 0.13, w * 0.8, 0.06, 0.055, wood);
      for (const z of [-1, 1])
        block(0, z * d * 0.35, h - 0.12, w * 0.82, 0.05, 0.12, wood);
    }
    if (look.classic || look.lacquer)
      block(0, 0, h - 0.025, w * 0.98, d * 0.98, 0.026, metal);
  }
  switch (kind) {
    case "sofa":
      block(0, 0, 0.05, 2.07, 0.8, 0.14, wood, true);
      block(0, 0, 0.14, 2.15, 0.86, 0.34, look.timber ? wood : fabric, true);
      if (look.timber) {
        for (let j = -7; j <= 7; j++)
          block(0.14 * j, -0.36, 0.47, 0.046, 0.07, 0.43, wood);
        block(0, -0.36, 0.87, 2.1, 0.1, 0.08, wood);
      } else block(0, -0.36, 0.43, 2.15, 0.2, 0.47, fabric, true);
      for (const k of [-1, 1]) {
        block(
          k * 0.99,
          0,
          0.33,
          0.18,
          0.84,
          0.33,
          look.timber ? wood : fabric,
          true,
        );
        block(k * 0.65, -0.13, 0.54, 0.39, 0.15, 0.33, linen, true).rotation.x =
          -0.24;
        if (look.panel)
          block(
            k * 0.36,
            -0.17,
            0.54,
            0.28,
            0.15,
            0.25,
            s.floor,
            true,
          ).rotation.x = -0.24;
        block(k * 0.45, 0.03, 0.46, 0.87, 0.61, 0.12, fabric, true);
      }
      break;
    case "bed":
      block(0, 0, 0.04, 1.65, 2.1, 0.28, wood, true);
      block(0, -1, 0.29, 1.65, 0.09, 0.68, look.panel ? linen : wood, true);
      if (look.wood)
        block(0, -1, 0.94, 1.65, 0.1, 0.065, look.classic ? metal : wood, true);
      block(0, 0.64, 0.592, 1.58, 0.26, 0.02, linen);
      block(0, 0, 0.31, 1.57, 2, 0.19, "#f0e9de", true);
      block(0, 0.25, 0.5, 1.58, 1.43, 0.09, fabric, true);
      for (const k of [-1, 1])
        block(0.39 * k, -0.71, 0.5, 0.66, 0.39, 0.11, "#f9f5ed", true);
      break;
    case "wardrobe":
      block(0, 0, 0, 1.5, 0.55, 1.97, wood);
      for (const k of [-1, 1]) {
        block(
          0.37 * k,
          0.281,
          0.07,
          0.72,
          0.014,
          1.83,
          look.panel ? s.wall : wood,
        );
        if (look.timber)
          for (let i = -2; i <= 2; i++)
            block(0.37 * k + i * 0.115, 0.292, 0.94, 0.023, 0.015, 0.84, linen);
      }
      for (const k of [-1, 1])
        block(k * 0.07, 0.29, 0.82, 0.025, 0.03, 0.26, metal);
      break;
    case "desk":
      table(1.45, 0.65, 0.72);
      block(0, 0.62, 0.03, 0.49, 0.5, 0.43, fabric, true);
      break;
    case "dining":
      table(1.52, 0.85, 0.73);
      block(0, 0, 0.811, 1.53, 0.25, 0.008, linen);
      round(0, 0, 0.82, 0.08, 0.1, 0.18, look.arch ? "#af623a" : fabric);
      for (const x of [-0.43, 0.43])
        for (const z of [-0.25, 0.25])
          round(x, z, 0.812, 0.14, 0.11, 0.017, "#f6f1e4");
      for (const x of [-0.43, 0.43])
        for (const z of [-0.69, 0.69]) {
          block(x, z, 0.08, 0.38, 0.36, 0.39, fabric, true);
          block(x, z + Math.sign(z) * 0.15, 0.42, 0.38, 0.07, 0.32, wood, true);
        }
      break;
    case "coffee":
      if (soft) {
        round(0, 0, 0.3, 0.44, 0.44, 0.07, wood);
        round(0, 0, 0, 0.15, 0.18, 0.3, wood);
      } else table(0.94, 0.52, 0.32);
      round(0, 0, 0.405, 0.14, 0.14, 0.02, metal);
      round(0, 0, 0.425, 0.085, 0.065, 0.095, linen);
      break;
    case "counter":
      block(0, 0, 0, 1.75, 0.62, 0.86, wood);
      block(0, 0, 0.86, 1.8, 0.65, 0.06, "#e8e5dd");
      break;
    case "sink":
      block(0, 0, 0, 0.66, 0.5, 0.78, wood);
      round(0, 0, 0.78, 0.27, 0.17, 0.14, "#faf7ef");
      round(0.18, -0.18, 0.89, 0.017, 0.017, 0.16, metal);
      break;
    case "wc":
      round(0, 0.02, 0, 0.25, 0.17, 0.43, "#faf9f3");
      block(0, -0.23, 0.32, 0.43, 0.17, 0.38, "#faf9f3", true);
      break;
    case "plant":
      round(
        0,
        0,
        0,
        0.19,
        0.13,
        0.32,
        look.arch ? "#a4522e" : look.panel ? linen : "#c79977",
      );
      round(0, 0, 0.29, 0.21, 0.21, 0.055, look.arch ? "#7f4325" : wood);
      for (let i = 0; i < 7; i++) {
        const leaf = new THREE.Mesh(
          new THREE.SphereGeometry(0.16, 12, 8),
          new THREE.MeshStandardMaterial({
            color: i % 2 ? "#798872" : "#526e57",
          }),
        );
        leaf.scale.set(0.65, 1.8, 0.7);
        leaf.position.set(
          Math.sin(i * 2) * 0.14,
          0.55 + i * 0.045,
          Math.cos(i * 2) * 0.14,
        );
        group.add(leaf);
      }
      break;
    case "rug":
      block(0, 0, 0.004, 2.4, 1.65, 0.018, fabric, true);
      block(0, 0, 0.022, 2.24, 1.49, 0.002, linen);
      block(0, 0, 0.024, 2.17, 1.42, 0.002, fabric);
      if (look.wood)
        for (let i = -3; i <= 3; i++)
          for (const z of [-0.52, 0.52])
            block(i * 0.29, z, 0.026, 0.12, 0.12, 0.002, linen).rotation.y =
              Math.PI / 4;
      break;
    case "pendant":
      round(0, 0, 0.27, 0.012, 0.012, 0.38, metal);
      round(
        0,
        0,
        0,
        0.12,
        0.34,
        0.27,
        s.light === "warm" ? "#edcc8f" : "#ece7dc",
      );
      break;
    case "track":
      block(0, 0, 0.15, 1, 0.065, 0.04, metal);
      for (const x of [-0.36, 0, 0.36])
        round(x, 0, 0, 0.065, 0.065, 0.15, metal);
      break;
    case "lamp":
      round(0, 0, 0, 0.19, 0.21, 0.06, metal);
      round(0, 0, 0.06, 0.025, 0.025, 1.13, metal);
      if (look.timber) {
        block(0, 0, 1.1, 0.36, 0.36, 0.52, linen);
        for (const x of [-0.19, 0.19])
          for (const z of [-0.19, 0.19])
            block(x, z, 1.1, 0.032, 0.032, 0.52, wood);
        for (const y of [1.08, 1.6]) block(0, 0, y, 0.46, 0.46, 0.05, wood);
        break;
      }
      round(
        0,
        0,
        1.19,
        0.17,
        0.31,
        0.36,
        s.light === "warm"
          ? "#ffdda1"
          : s.light === "cool"
            ? "#ddefff"
            : "#fffaea",
      );
      break;
  }
  return group;
}
// Use the same unscaled meshes for plan checks and rendering, even if
// WebGL is unavailable. The desk and chair, for example, are asymmetric.
const sizes = new Map();
export function measure(kind, style) {
  const key = [kind, style.form, style.preset].join(":");
  if (!sizes.has(key)) {
    const sample = article(kind, style);
    const bounds = new THREE.Box3().setFromObject(sample);
    const center = bounds.getCenter(new THREE.Vector3());
    const size = bounds.getSize(new THREE.Vector3());
    sizes.set(key, { width: size.x, depth: size.z, height: size.y, center });
    sample.traverse((o) => {
      o.geometry?.dispose();
      o.material?.dispose();
    });
  }
  return sizes.get(key);
}

function dispose(group) {
  const materials = new Set();
  group.traverse((o) => {
    o.geometry?.dispose();
    if (o.material) materials.add(o.material);
  });
  for (const m of materials) {
    m.map?.dispose();
    m.dispose();
  }
}

function buildGroup(project, cut, ceiling, shell) {
  const group = new THREE.Group();
  group.name = shell ? "Architecture" : "Furnished";
  const p = shell
    ? {
        ...project,
        style: { wall: "#f8f8f5", floor: "#eeeeed", light: "neutral" },
        rooms: project.rooms.map((r) => ({ ...r, items: [], style: {} })),
      }
    : project;
  const W = p.width,
    D = W / p.aspect;
  function box(w, h, d, x, y, z, color) {
    const m = new THREE.Mesh(
      new THREE.BoxGeometry(w, h, d),
      new THREE.MeshStandardMaterial({ color }),
    );
    m.position.set(x, y, z);
    group.add(m);
    return m;
  }
  for (const [roomIndex, r] of p.rooms.entries()) {
    const s = { ...p.style, ...r.style },
      w = r.w * W,
      d = r.h * D;
    for (const part of zonesOf(r)) {
      const pw = part.w * W,
        pd = part.h * D;
      const x = (part.x + part.w / 2) * W,
        z = (part.y + part.h / 2) * D;
      box(pw, 0.145, pd, x, -0.065, z, "#998d7d");
      const tile = floorMap(s);
      tile.repeat.set(pw / 2.2, pd / 2.2);
      tile.offset.set((part.x * W) / 2.2, (-(part.y + part.h) * D) / 2.2);
      const floor = new THREE.Mesh(
        new THREE.PlaneGeometry(pw, pd),
        new THREE.MeshStandardMaterial({
          map: tile,
          color: { warm: "#fff7e8", neutral: "#ffffff", cool: "#eff6ff" }[
            s.light
          ],
        }),
      );
      floor.rotation.x = -Math.PI / 2;
      floor.position.set(x, 0.012, z);
      floor.name = "room_" + (roomIndex + 1) + "_floor";
      floor.userData.room = roomIndex;
      group.add(floor);
    }
    for (const [i, f] of r.items.entries()) {
      if (cut && !ceiling && ["pendant", "track"].includes(f.kind)) continue;
      const obj = article(f.kind, s);
      obj.name = "room_" + (roomIndex + 1) + "_" + f.kind + "_" + (i + 1);
      obj.rotation.y = (f.angle * Math.PI) / 180;
      const { height, center } = measure(f.kind, s);
      for (const mesh of obj.children) {
        mesh.userData.room = roomIndex;
        mesh.position.x -= center.x;
        mesh.position.z -= center.z;
      }
      obj.position.set(
        r.x * W + f.u * w,
        ["pendant", "track"].includes(f.kind)
          ? p.height - height
          : f.kind === "rug"
            ? 0.012
            : 0.034,
        r.y * D + f.v * d,
      );
      group.add(obj);
    }
  }
  const tileCache = new Map();
  function materialFor(s) {
    const key = [s.wallFinish, s.wall].join(":");
    if (tileCache.has(key)) return tileCache.get(key);
    const c = document.createElement("canvas");
    c.width = c.height = 128;
    const g = c.getContext("2d");
    g.fillStyle = s.wall;
    g.fillRect(0, 0, 128, 128);
    if (s.wallFinish === "brick") {
      g.strokeStyle = "#53412b44";
      g.lineWidth = 3;
      for (let y = 0; y < 128; y += 32)
        for (let x = -64 + (y % 64); x < 128; x += 64)
          g.strokeRect(x, y, 64, 32);
    } else if (s.wallFinish === "fluted") {
      g.fillStyle = "#6d442337";
      for (let x = 0; x < 128; x += 8) g.fillRect(x, 0, 2, 128);
    } else if (s.wallFinish === "panel") {
      g.strokeStyle = "#61564355";
      g.lineWidth = 3;
      g.strokeRect(8, 8, 112, 112);
      g.strokeStyle = "#fff9e0aa";
      g.strokeRect(10, 10, 108, 108);
    }
    const texture = new THREE.CanvasTexture(c);
    texture.wrapS = texture.wrapT = THREE.RepeatWrapping;
    texture.colorSpace = THREE.SRGBColorSpace;
    const m = new THREE.MeshStandardMaterial({ map: texture });
    tileCache.set(key, m);
    return m;
  }
  const decorated = p.rooms.filter((r) => Object.keys(r.style).length);
  const finishesByZone = decorated.flatMap((r) => {
    const style = { ...p.style, ...r.style };
    return zonesOf(r).map((z) => ({
      left: z.x * W,
      top: z.y * D,
      right: (z.x + z.w) * W,
      bottom: (z.y + z.h) * D,
      style,
    }));
  });
  for (const w of p.walls) {
    const dx = (w.x2 - w.x1) * W,
      dz = (w.y2 - w.y1) * D;
    const len = Math.hypot(dx, dz),
      ux = dx / len,
      uz = dz / len;
    const x = ((w.x1 + w.x2) * W) / 2,
      z = ((w.y1 + w.y2) * D) / 2;
    const H = cut ? Math.min(0.72, p.height) : p.height;
    const angle = -Math.atan2(dz, dx);
    function panel(
      h,
      y,
      c,
      width = len,
      depth = WALL_DEPTH,
      along = 0,
      side = 0,
    ) {
      const obj = box(
        width,
        h,
        depth,
        x + along * ux - side * uz,
        y,
        z + along * uz + side * ux,
        c,
      );
      obj.rotation.y = angle;
      return obj;
    }
    panel(0.14, -0.069, "#998d7d");
    const localStyle = (t, side) => {
      const offset = side * (WALL_DEPTH / 2 + 0.015);
      const r = decorated.find((r) =>
        contains(
          r,
          (x + t * ux - offset * uz) / W,
          (z + t * uz + offset * ux) / D,
        ),
      );
      return r ? { ...p.style, ...r.style } : p.style;
    };
    if (w.kind === "wall") {
      panel(H, H / 2, p.style.wall);
      // Split the two faces independently at room limits so a bedroom
      // finish does not replace the entire length of a shared wall.
      for (const side of [-1, 1])
        for (const { lo, hi, style: s } of faceSpans(
          finishesByZone,
          x,
          z,
          ux,
          uz,
          len,
          side * (WALL_DEPTH / 2 + 0.015),
          p.style,
        )) {
          const width = hi - lo,
            t = (lo + hi) / 2,
            look = finishOf(s);
          const offset = side * (WALL_DEPTH / 2 + 0.003);
          if (
            s.wall !== p.style.wall ||
            (s.wallFinish && s.wallFinish !== "paint")
          ) {
            const geo = new THREE.PlaneGeometry(width, H);
            for (let k = 0; k < 4; k++) {
              const uv = geo.attributes.uv;
              uv.setXY(k, (uv.getX(k) * width) / 0.9, (uv.getY(k) * H) / 0.9);
            }
            const face = new THREE.Mesh(geo, materialFor(s));
            face.rotation.y = angle + (side === 1 ? 0 : Math.PI);
            face.position.set(
              x + t * ux - offset * uz,
              H / 2,
              z + t * uz + offset * ux,
            );
            group.add(face);
          }
          if (look.trim) {
            panel(0.105, 0.065, look.trim, width, 0.021, t, offset);
            if (look.timber || look.panel)
              panel(0.055, H - 0.035, look.trim, width, 0.021, t, offset);
            if (look.timber) {
              const count = Math.min(12, Math.max(1, Math.ceil(width / 2.3)));
              for (let j = 0; j <= count; j++)
                panel(
                  H,
                  H / 2,
                  look.trim,
                  0.072,
                  0.027,
                  t + width * (j / count - 0.5),
                  offset,
                );
            }
            if (look.panel && !cut)
              panel(0.05, 0.92, look.trim, width, 0.021, t, offset);
          }
        }
      continue;
    }
    const s =
      [localStyle(0, 1), localStyle(0, -1)].find((s) => s !== p.style) ||
      p.style;
    const look = finishOf(s),
      trim = look.trim || "#846447";
    const jamb = Math.min(len * 0.13, 0.065);
    if (w.kind === "window") {
      const sill = H * 0.3,
        clear = H * 0.57;
      panel(sill, sill / 2, s.wall);
      panel(H - sill - clear, (H + sill + clear) / 2, s.wall);
      const glass = panel(clear, sill + clear / 2, "#8ebfca", len, 0.026);
      glass.material.transparent = true;
      glass.material.opacity = 0.48;
      for (const y of [sill, sill + clear])
        panel(0.055, y, trim, len, WALL_DEPTH + 0.055);
      const cols = look.timber ? 6 : look.panel ? 4 : 2;
      for (let i = 0; i <= cols; i++)
        panel(
          clear,
          sill + clear / 2,
          trim,
          i === 0 || i === cols ? jamb : 0.032,
          0.085,
          (len - jamb) * (i / cols - 0.5),
        );
      if (look.timber || look.panel)
        for (const y of look.lacquer ? [0.22, 0.78] : [0.5])
          panel(0.03, sill + clear * y, trim, len, 0.09);
    } else {
      const height = cut ? H : Math.min(2.22, H * 0.84);
      for (const sign of [-1, 1])
        panel(
          height,
          height / 2,
          trim,
          jamb,
          WALL_DEPTH + 0.024,
          (sign * (len - jamb)) / 2,
        );
      if (!cut) {
        panel(H - height, (height + H) / 2, s.wall);
        if (look.arch) {
          const radius = len / 2 - jamb,
            rise = Math.min(radius, 0.38);
          const arch = new THREE.Shape();
          arch.moveTo(-radius, height - rise);
          arch.bezierCurveTo(
            -radius,
            height + rise / 3,
            radius,
            height + rise / 3,
            radius,
            height - rise,
          );
          arch.lineTo(radius, height + 0.06);
          arch.lineTo(-radius, height + 0.06);
          arch.closePath();
          const geo = new THREE.ExtrudeGeometry(arch, {
            depth: WALL_DEPTH + 0.022,
            bevelEnabled: false,
          });
          geo.translate(0, 0, -(WALL_DEPTH + 0.022) / 2);
          const mesh = new THREE.Mesh(
            geo,
            new THREE.MeshStandardMaterial({ color: trim }),
          );
          mesh.position.set(x, 0, z);
          mesh.rotation.y = angle;
          group.add(mesh);
        } else panel(0.1, height, trim, len + 0.04, WALL_DEPTH + 0.028);
      }
    }
  }
  group.traverse((o) => {
    if (o.isMesh) {
      o.castShadow = !o.material.transparent;
      o.receiveShadow = true;
    }
  });
  return group;
}

// Build a separate full-height group so export never changes the user's
// cut plane, camera, undo state or local viewport. No plan images or prompts.
export async function exportGLB(p, shell) {
  const group = buildGroup(p, false, true, shell);
  try {
    if (!group.children.length) throw Error("请先导入有房间或墙线的平面图");
    group.updateMatrixWorld(true);
    return await new GLTFExporter().parseAsync(group, { binary: true });
  } finally {
    dispose(group);
  }
}

export function viewport(canvas, onRoom) {
  const renderer = new THREE.WebGLRenderer({
    canvas,
    antialias: true,
    preserveDrawingBuffer: true,
  });
  renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
  renderer.setClearColor("#e9ece5");
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFShadowMap;
  const scene = new THREE.Scene(),
    camera = new THREE.PerspectiveCamera(36, 1, 0.02, 2000);
  const ctl = new OrbitControls(camera, canvas);
  ctl.maxPolarAngle = Math.PI * 0.485;
  let group,
    fittedView = false,
    focused = null,
    press = null;
  const ray = new THREE.Raycaster();
  canvas.addEventListener("pointerdown", (e) => {
    press =
      e.isPrimary && e.button === 0 ? { x: e.clientX, y: e.clientY } : null;
  });
  canvas.addEventListener("pointercancel", () => {
    press = null;
  });
  canvas.addEventListener("pointerup", (e) => {
    if (
      !press ||
      !e.isPrimary ||
      Math.hypot(e.clientX - press.x, e.clientY - press.y) > 4
    )
      return;
    press = null;
    const rect = canvas.getBoundingClientRect();
    ray.setFromCamera(
      new THREE.Vector2(
        (2 * (e.clientX - rect.left)) / rect.width - 1,
        1 - (2 * (e.clientY - rect.top)) / rect.height,
      ),
      camera,
    );
    const hit = ray.intersectObject(group, true)[0];
    if (!hit || hit.object.userData.room !== undefined)
      onRoom(hit?.object.userData.room);
  });
  const sky = new THREE.HemisphereLight("#fff7e5", "#b7b6ab", 2);
  scene.add(sky);
  const sun = new THREE.DirectionalLight("#fff5dc", 2);
  sun.castShadow = true;
  sun.shadow.mapSize.set(2048, 2048);
  sun.shadow.bias = -0.0004;
  sun.shadow.normalBias = 0.012;
  scene.add(sun, sun.target);
  function draw() {
    renderer.render(scene, camera);
  }
  ctl.addEventListener("change", draw);
  ctl.addEventListener("start", () => {
    fittedView = null;
  });
  new ResizeObserver(() => {
    const w = canvas.clientWidth,
      h = canvas.clientHeight;
    if (!w || !h) return;
    renderer.setSize(w, h, false);
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
    if (group && fittedView !== null) view(fittedView, focused);
    else draw();
  }).observe(canvas);

  function view(top = false, roomIndex = null) {
    fittedView = top;
    focused = roomIndex;
    const bounds = new THREE.Box3();
    if (focused !== null) {
      group.traverse((o) => {
        if (o.isMesh && o.userData.room === focused) bounds.expandByObject(o);
      });
      if (!bounds.isEmpty()) bounds.expandByScalar(0.2);
    }
    if (bounds.isEmpty()) bounds.setFromObject(group);
    const center = bounds.getCenter(new THREE.Vector3());
    const back = new THREE.Vector3(
      ...(top ? [0, 1, 0.001] : [0.66, 1.02, 1]),
    ).normalize();
    const right = new THREE.Vector3().crossVectors(camera.up, back).normalize();
    const up = new THREE.Vector3().crossVectors(back, right);
    const slope = Math.tan(THREE.MathUtils.degToRad(camera.fov / 2));
    // Fit every corner to both axes of the frustum, including the nearer
    // corners on narrow phones. Respect a manually orbited view on resize.
    let distance = 1;
    if (!bounds.isEmpty()) {
      for (const x of [bounds.min.x, bounds.max.x])
        for (const y of [bounds.min.y, bounds.max.y])
          for (const z of [bounds.min.z, bounds.max.z]) {
            const delta = new THREE.Vector3(x, y, z).sub(center);
            const span = Math.max(
              Math.abs(delta.dot(right)) / camera.aspect,
              Math.abs(delta.dot(up)),
            );
            distance = Math.max(
              distance,
              delta.dot(back) + (1.055 * span) / slope,
            );
          }
    }
    camera.far = Math.max(2000, distance * 4);
    camera.updateProjectionMatrix();
    camera.position.copy(center).addScaledVector(back, distance);
    ctl.target.copy(center);
    ctl.update();
    draw();
  }
  function paint(p, cut, fit, ceiling = false, shell = false) {
    if (group) {
      scene.remove(group);
      dispose(group);
    }
    group = buildGroup(p, cut, ceiling, shell);
    scene.add(group);
    const W = p.width,
      D = W / p.aspect;
    const span = Math.max(W, D);
    const center = new THREE.Vector3(W / 2, 0.18, D / 2);
    sun.target.position.copy(center);
    sun.position
      .copy(center)
      .add(new THREE.Vector3(-span, span * 1.7, span * 0.6));
    Object.assign(sun.shadow.camera, {
      left: -span,
      right: span,
      top: span,
      bottom: -span,
      near: 0.1,
      far: span * 6,
    });
    sun.shadow.camera.updateProjectionMatrix();
    sun.color.set(
      shell
        ? "#ffffff"
        : { warm: "#ffeac8", neutral: "#ffffff", cool: "#dceaff" }[
            p.style.light
          ],
    );
    if (fit) view();
    else if (fittedView !== null) view(fittedView, focused);
    else draw();
  }
  function reviewImage() {
    draw();
    const thumb = document.createElement("canvas"),
      ratio = Math.min(1, 900 / Math.max(canvas.width, canvas.height));
    thumb.width = Math.max(1, Math.round(canvas.width * ratio));
    thumb.height = Math.max(1, Math.round(canvas.height * ratio));
    thumb.getContext("2d").drawImage(canvas, 0, 0, thumb.width, thumb.height);
    return thumb.toDataURL("image/jpeg", 0.82);
  }
  return {
    paint,
    view,
    reviewImage,
    png: () => {
      draw();
      return canvas.toDataURL("image/png");
    },
  };
}
