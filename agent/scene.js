import * as THREE from "three";
import { WALL_DEPTH } from "./layout.js";
import { OrbitControls } from "three/examples/jsm/controls/OrbitControls.js";
import { RoundedBoxGeometry } from "three/examples/jsm/geometries/RoundedBoxGeometry.js";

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
  if (["walnut", "oak"].includes(style.surface)) {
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
  } else {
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
    wood = s.surface === "walnut" ? "#674b39" : "#ba956c",
    metal = "#46443d",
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
        block(x * w * 0.38, z * d * 0.35, 0, 0.07, 0.07, h, metal);
  }
  switch (kind) {
    case "sofa":
      block(0, 0, 0.14, 2.15, 0.86, 0.34, fabric, true);
      block(0, -0.36, 0.43, 2.15, 0.2, 0.47, fabric, true);
      for (const k of [-1, 1]) {
        block(k * 0.99, 0, 0.33, 0.18, 0.84, 0.33, fabric, true);
        block(k * 0.45, 0.03, 0.46, 0.87, 0.61, 0.12, fabric, true);
      }
      break;
    case "bed":
      block(0, 0, 0.04, 1.65, 2.1, 0.28, wood, true);
      block(0, 0, 0.31, 1.57, 2, 0.19, "#f0e9de", true);
      block(0, 0.25, 0.5, 1.58, 1.43, 0.09, fabric, true);
      for (const k of [-1, 1])
        block(0.39 * k, -0.71, 0.5, 0.66, 0.39, 0.11, "#f9f5ed", true);
      break;
    case "wardrobe":
      block(0, 0, 0, 1.5, 0.55, 1.97, wood);
      for (const k of [-1, 1])
        block(k * 0.07, 0.29, 0.82, 0.025, 0.03, 0.26, metal);
      break;
    case "desk":
      table(1.45, 0.65, 0.72);
      block(0, 0.62, 0.03, 0.49, 0.5, 0.43, fabric, true);
      break;
    case "dining":
      table(1.52, 0.85, 0.73);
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
      round(0, 0, 0, 0.19, 0.13, 0.32, "#c79977");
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
  const key = kind + ":" + style.form;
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

export function viewport(canvas) {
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
    fittedView = false;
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
    if (group && fittedView !== null) view(fittedView);
    else draw();
  }).observe(canvas);

  function view(top = false) {
    fittedView = top;
    const bounds = new THREE.Box3().setFromObject(group);
    const center = bounds.getCenter(new THREE.Vector3());
    const back = new THREE.Vector3(
      ...(top ? [0, 1, 0.001] : [0.82, 0.84, 1]),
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
              delta.dot(back) + (1.09 * span) / slope,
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
  function paint(p, cut, fit) {
    if (group) {
      scene.remove(group);
      group.traverse((o) => {
        o.geometry?.dispose();
        if (o.material) {
          o.material.map?.dispose();
          o.material.dispose();
        }
      });
    }
    group = new THREE.Group();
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
      { warm: "#ffeac8", neutral: "#ffffff", cool: "#dceaff" }[p.style.light],
    );
    function box(w, h, d, x, y, z, color) {
      const m = new THREE.Mesh(
        new THREE.BoxGeometry(w, h, d),
        new THREE.MeshStandardMaterial({ color }),
      );
      m.position.set(x, y, z);
      group.add(m);
      return m;
    }
    for (const r of p.rooms) {
      const s = { ...p.style, ...r.style },
        w = r.w * W,
        d = r.h * D;
      const tile = floorMap(s);
      tile.repeat.set(w / 2.2, d / 2.2);
      const floor = new THREE.Mesh(
        new THREE.PlaneGeometry(w, d),
        new THREE.MeshStandardMaterial({
          map: tile,
          color: { warm: "#fff7e8", neutral: "#ffffff", cool: "#eff6ff" }[
            s.light
          ],
        }),
      );
      floor.rotation.x = -Math.PI / 2;
      floor.position.set((r.x + r.w / 2) * W, 0.012, (r.y + r.h / 2) * D);
      group.add(floor);
      for (const f of r.items) {
        const obj = article(f.kind, s);
        obj.rotation.y = (f.angle * Math.PI) / 180;
        const { height, center } = measure(f.kind, s);
        for (const mesh of obj.children) {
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
    for (const w of p.walls) {
      const dx = (w.x2 - w.x1) * W,
        dz = (w.y2 - w.y1) * D,
        len = Math.hypot(dx, dz),
        x = (w.x1 + w.x2) / 2,
        z = (w.y1 + w.y2) / 2;
      const r = p.rooms.find(
        (r) =>
          x >= r.x - 0.025 &&
          x <= r.x + r.w + 0.025 &&
          z >= r.y - 0.025 &&
          z <= r.y + r.h + 0.025,
      );
      const color = r?.style.wall || p.style.wall,
        H = cut ? Math.min(0.62, p.height) : p.height;
      const panel = (h, y, c) => {
        const obj = box(len, h, WALL_DEPTH, x * W, y, z * D, c);
        obj.rotation.y = -Math.atan2(dz, dx);
        return obj;
      };
      if (w.kind === "wall") {
        const mesh = panel(H, H / 2, color);
        const finish = r?.style.wallFinish || p.style.wallFinish || "paint";
        if (finish !== "paint") {
          const c = document.createElement("canvas");
          c.width = c.height = 128;
          const g = c.getContext("2d");
          g.fillStyle = "#ffffff";
          g.fillRect(0, 0, 128, 128);
          if (finish === "brick") {
            g.strokeStyle = "#a79b90";
            g.lineWidth = 3;
            for (let y = 0; y < 128; y += 32)
              for (let x = -64 + (y % 64); x < 128; x += 64)
                g.strokeRect(x, y, 64, 32);
          } else if (finish === "fluted") {
            for (let x = 0; x < 128; x += 12) {
              g.fillStyle = "#bbac9a";
              g.fillRect(x, 0, 3, 128);
            }
          } else {
            g.strokeStyle = "#b8ab98";
            g.lineWidth = 3;
            g.strokeRect(5, 5, 118, 118);
            g.lineWidth = 1;
            g.strokeRect(10, 10, 108, 108);
          }
          const texture = new THREE.CanvasTexture(c);
          texture.wrapS = texture.wrapT = THREE.RepeatWrapping;
          texture.repeat.set(len / 0.9, H / 0.9);
          texture.colorSpace = THREE.SRGBColorSpace;
          mesh.material.map = texture;
        }
      }
      if (w.kind === "window") {
        panel(H * 0.3, H * 0.15, color);
        const glass = panel(H * 0.55, H * 0.575, "#9ec8d1");
        glass.material.transparent = true;
        glass.material.opacity = 0.42;
        panel(H * 0.15, H * 0.925, color);
      }
      if (w.kind === "door" && !cut)
        panel(p.height * 0.18, p.height * 0.91, color);
    }
    group.traverse((o) => {
      if (o.isMesh) {
        o.castShadow = !o.material.transparent;
        o.receiveShadow = true;
      }
    });
    if (fit) view();
    else if (fittedView !== null) view(fittedView);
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
