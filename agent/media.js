import { room } from "./model.js";

function canvasFor(source, limit) {
  const w = source.videoWidth || source.naturalWidth || source.width,
    h = source.videoHeight || source.naturalHeight || source.height;
  if (!w || !h) throw Error("无法读取媒体尺寸");
  const scale = Math.min(1, limit / Math.max(w, h)),
    canvas = document.createElement("canvas");
  canvas.width = Math.max(1, Math.round(w * scale));
  canvas.height = Math.max(1, Math.round(h * scale));
  const ctx = canvas.getContext("2d", { willReadFrequently: true });
  ctx.fillStyle = "#fff";
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.drawImage(source, 0, 0, canvas.width, canvas.height);
  return canvas;
}
export function imageFrom(url) {
  return new Promise((resolve, reject) => {
    const im = new Image();
    im.onload = () => resolve(im);
    im.onerror = () => reject(Error("图片解码失败，请使用 PNG、JPEG 或 WebP"));
    im.src = url;
  });
}
function event(el, name, action) {
  return new Promise((resolve, reject) => {
    function done(e) {
      clearTimeout(timer);
      el.removeEventListener(name, done);
      el.removeEventListener("error", done);
      if (e?.type === name) resolve();
      else reject(Error("无法解码视频，请尝试 MP4 或 WebM"));
    }
    const timer = setTimeout(done, 20000);
    el.addEventListener(name, done);
    el.addEventListener("error", done);
    action();
  });
}
export async function frames(file, videoOK) {
  const isVideo = file.type.startsWith("video/");
  if (isVideo && !videoOK) throw Error("户型输入需要图片");
  const url = URL.createObjectURL(file);
  let v;
  try {
    if (!isVideo) return [canvasFor(await imageFrom(url), 1280)];
    v = document.createElement("video");
    v.muted = true;
    v.preload = "auto";
    await event(v, "loadeddata", () => {
      v.src = url;
    });
    if (!Number.isFinite(v.duration) || v.duration <= 0)
      throw Error("无法读取视频时长");
    const result = [];
    for (const t of [0.12, 0.36, 0.6, 0.84]) {
      await event(v, "seeked", () => {
        v.currentTime = v.duration * t;
      });
      result.push(canvasFor(v, 768));
    }
    return result;
  } finally {
    if (v) {
      v.removeAttribute("src");
      v.load();
    }
    URL.revokeObjectURL(url);
  }
}
export function referencePalette(frames) {
  const bins = new Map();
  for (const f of frames) {
    const c = canvasFor(f, 80),
      pixels = c.getContext("2d").getImageData(0, 0, c.width, c.height).data;
    for (let i = 0; i < pixels.length; i += 4) {
      const rgb = [pixels[i], pixels[i + 1], pixels[i + 2]];
      if (Math.max(...rgb) < 18 || Math.min(...rgb) > 250) continue;
      const key = rgb.map((v) => v >> 5).join("-"),
        bin = bins.get(key) || [0, 0, 0, 0];
      rgb.forEach((v, k) => (bin[k] += v));
      bin[3]++;
      bins.set(key, bin);
    }
  }
  const ranked = [...bins.values()]
    .sort((a, b) => b[3] - a[3])
    .map((bin) => bin.slice(0, 3).map((v) => Math.round(v / bin[3])));
  const picks = [];
  for (const rgb of ranked) {
    if (picks.every((p) => Math.hypot(...rgb.map((v, i) => v - p[i])) > 40))
      picks.push(rgb);
    if (picks.length === 4) break;
  }
  if (!picks.length) throw Error("参考画面缺少可用颜色，请换一张室内画面");
  const light = (c) => 0.299 * c[0] + 0.587 * c[1] + 0.114 * c[2],
    hex = (c) => "#" + c.map((v) => v.toString(16).padStart(2, "0")).join("");
  picks.sort((a, b) => light(b) - light(a));
  return {
    wall: hex(picks[0]),
    floor: hex(picks[Math.floor(picks.length / 2)]),
    accent: hex(picks.at(-1)),
  };
}
function scan(mask, w, h, vertical) {
  const runs = [],
    across = vertical ? w : h,
    along = vertical ? h : w,
    minimum = Math.max(8, Math.round(along * 0.06));
  let active = [];
  for (let row = 0; row < across; row++) {
    const next = [];
    let start = -1;
    for (let col = 0; col <= along; col++) {
      const ink = col < along && mask[vertical ? col * w + row : row * w + col];
      if (ink && start < 0) start = col;
      if (ink || start < 0) continue;
      if (col - start >= minimum) {
        const prev = active.find(
          (r) =>
            !next.includes(r) &&
            Math.min(r.end, col) - Math.max(r.start, start) >
              0.78 * Math.max(r.end - r.start, col - start),
        );
        if (prev) {
          prev.last = row;
          prev.start = Math.min(prev.start, start);
          prev.end = Math.max(prev.end, col);
          next.push(prev);
        } else {
          const r = { first: row, last: row, start, end: col };
          runs.push(r);
          next.push(r);
        }
      }
      start = -1;
    }
    active = next;
  }
  return runs
    .filter((r) => r.last - r.first < 0.08 * across)
    .map((r) => {
      const pos = (r.first + r.last + 1) / 2 / across,
        a = r.start / along,
        b = r.end / along;
      return vertical
        ? { x1: pos, y1: a, x2: pos, y2: b, kind: "wall" }
        : { x1: a, y1: pos, x2: b, y2: pos, kind: "wall" };
    });
}
// Close short gaps only between aligned wall ends. Filling all gaps
// between ink pixels would erase narrow corridors and small rooms.
function sealGaps(walls, grid, n) {
  for (const vertical of [true, false]) {
    const lines = new Map();
    for (const wall of walls) {
      if ((wall.x1 === wall.x2) !== vertical) continue;
      const offset = Math.round((vertical ? wall.x1 : wall.y1) * (n - 1));
      const from = vertical ? wall.y1 : wall.x1;
      const to = vertical ? wall.y2 : wall.x2;
      if (!lines.has(offset)) lines.set(offset, []);
      lines.get(offset).push([from, to]);
    }
    for (const [offset, spans] of lines) {
      spans.sort((a, b) => a[0] - b[0]);
      let last = -Infinity;
      for (const [from, to] of spans) {
        if (from - last <= 0.1) {
          for (
            let i = Math.round(last * (n - 1));
            i <= Math.round(from * (n - 1));
            i++
          ) {
            // Match the wall raster's three-cell thickness at the jambs.
            for (
              let j = Math.max(0, offset - 1);
              j <= Math.min(n - 1, offset + 1);
              j++
            ) {
              grid[vertical ? i * n + j : j * n + i] = 1;
            }
          }
        }
        last = Math.max(last, to);
      }
    }
  }
}

function zones(walls) {
  const n = 128,
    grid = new Uint8Array(n * n);
  for (const w of walls) {
    const x0 = Math.max(0, Math.round(w.x1 * (n - 1)) - 1),
      x1 = Math.min(n - 1, Math.round(w.x2 * (n - 1)) + 1);
    const y0 = Math.max(0, Math.round(w.y1 * (n - 1)) - 1),
      y1 = Math.min(n - 1, Math.round(w.y2 * (n - 1)) + 1);
    for (let y = y0; y <= y1; y++)
      for (let x = x0; x <= x1; x++) grid[y * n + x] = 1;
  }
  sealGaps(walls, grid, n);
  const rooms = [];
  for (let i = 0; i < grid.length; i++) {
    if (grid[i]) continue;
    let left = n,
      top = n,
      right = 0,
      bottom = 0;
    const q = [i];
    grid[i] = 1;
    for (let j = 0; j < q.length; j++) {
      const x = q[j] % n,
        y = Math.floor(q[j] / n);
      left = Math.min(left, x);
      top = Math.min(top, y);
      right = Math.max(right, x);
      bottom = Math.max(bottom, y);
      for (const [a, b] of [
        [x - 1, y],
        [x + 1, y],
        [x, y - 1],
        [x, y + 1],
      ]) {
        if (a < 0 || b < 0 || a >= n || b >= n || grid[b * n + a]) continue;
        grid[b * n + a] = 1;
        q.push(b * n + a);
      }
    }
    if (
      left === 0 ||
      top === 0 ||
      right === n - 1 ||
      bottom === n - 1 ||
      q.length < 0.007 * n * n ||
      q.length < 0.87 * (right - left + 1) * (bottom - top + 1)
    )
      continue;
    rooms.push(
      room(
        "房间 " + (rooms.length + 1),
        left / n,
        top / n,
        (right - left + 1) / n,
        (bottom - top + 1) / n,
      ),
    );
  }
  return rooms;
}
export function extract(canvas) {
  const c = canvasFor(canvas, 480),
    w = c.width,
    h = c.height,
    pix = c.getContext("2d").getImageData(0, 0, w, h).data;
  const mask = new Uint8Array(w * h);
  const histogram = new Uint32Array(256);
  for (let i = 0; i < mask.length; i++) {
    mask[i] = Math.round(
      0.299 * pix[i * 4] + 0.587 * pix[i * 4 + 1] + 0.114 * pix[i * 4 + 2],
    );
    histogram[mask[i]]++;
  }
  // Use the 90th percentile to estimate paper brightness on grey scans.
  let paper = 255;
  let count = histogram[paper];
  while (paper > 0 && count < mask.length * 0.1) count += histogram[--paper];
  const threshold = Math.min(190, paper - 45);
  for (let i = 0; i < mask.length; i++) mask[i] = mask[i] < threshold;
  const walls = [...scan(mask, w, h, false), ...scan(mask, w, h, true)];
  if (walls.length > 800)
    throw Error("图面线条过密，请裁剪到单层或使用视觉模型识别");
  return { walls, rooms: zones(walls).slice(0, 60) };
}
