import { areaOf } from "./model.js";
import { reconstruct } from "./reconstruct.js";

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
function scan(mask, w, h, vertical, fraction) {
  const runs = [],
    across = vertical ? w : h,
    along = vertical ? h : w,
    minimum = Math.max(8, Math.round(along * fraction));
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
      return {
        pos,
        start: a,
        end: b,
        vertical,
        thickness: r.last - r.first + 1,
      };
    });
}

function pass(canvas, cleaned) {
  const c = canvasFor(canvas, cleaned ? 640 : 480),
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
  // Use the median to decide whether walls are light-on-dark, then
  // estimate the background at the bright end of the normalised spectrum.
  let dark = 0;
  for (let i = 0; i < 112; i++) dark += histogram[i];
  const invert = dark > mask.length * 0.55;
  if (invert) histogram.reverse();
  let paper = 255;
  let count = histogram[paper];
  while (paper > 0 && count < mask.length * 0.1) count += histogram[--paper];
  const threshold = Math.min(cleaned ? 200 : 190, paper - 45);
  for (let i = 0; i < mask.length; i++) {
    mask[i] = (invert ? 255 - mask[i] : mask[i]) < threshold;
    if (cleaned && mask[i]) {
      const a = pix[4 * i],
        b = pix[4 * i + 1],
        c = pix[4 * i + 2];
      if (Math.max(a, b, c) - Math.min(a, b, c) > 70) mask[i] = 0;
    }
  }
  if (cleaned) {
    // A 2x2 binary opening removes isolated ticks, dimensions and thin
    // furniture lines before looking for much shorter pieces of wall.
    const ink = mask.slice();
    mask.fill(0);
    for (let y = 0; y < h - 1; y++)
      for (let x = 0; x < w - 1; x++) {
        const i = y * w + x;
        if (ink[i] && ink[i + 1] && ink[i + w] && ink[i + w + 1])
          mask[i] = mask[i + 1] = mask[i + w] = mask[i + w + 1] = 1;
      }
  }
  const minimum = cleaned ? 0.02 : 0.042;
  return reconstruct(
    [...scan(mask, w, h, false, minimum), ...scan(mask, w, h, true, minimum)],
    w,
    h,
    cleaned,
  );
}

export function extract(canvas) {
  const primary = pass(canvas, false);
  const footprint = (plan) => plan.rooms.reduce((sum, r) => sum + areaOf(r), 0);
  const area = footprint(primary);
  if (area >= 0.1) return primary;
  // A retry is useful on fragmented scans, but never invent a fallback
  // floor or discard a valid first pass on a very dense second pass.
  let refined;
  try {
    refined = pass(canvas, true);
  } catch (error) {
    if (error instanceof RangeError) return primary;
    throw error;
  }
  if (footprint(refined) > area * 1.4) {
    refined.summary = "已增强浅色和短墙线，请重点核对外轮廓";
    return refined;
  }
  return primary;
}
