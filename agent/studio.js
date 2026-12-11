import {
  demo,
  defaultStyle,
  design,
  fittings,
  labels,
  roomTypes,
  furnish,
  room,
  item,
  validate,
  validStyle,
} from "./model.js";
import { frames, extract, referencePalette, imageFrom } from "./media.js";
import { viewport } from "./scene.js";

const $ = (id) => document.getElementById(id),
  options = (el, pairs) =>
    el.replaceChildren(...pairs.map(([v, t]) => new Option(t, v)));
for (const id of ["usage", "roomType"])
  options(
    $(id),
    roomTypes.map((x) => [x, x]),
  );
options(
  $("kind"),
  fittings.map((k, i) => [k, labels[i]]),
);
let p = demo(),
  undo = [],
  refs = [],
  palette = null,
  first = null,
  box = null,
  back = null,
  backURL = null,
  mode = "three",
  scene = null;
const copy = (x) => structuredClone(x);
function note(message, error = false) {
  $("status").textContent = message;
  $("status").dataset.error = error;
}
function commit(next, msg, fit = false) {
  next.history = [...next.history.slice(-39), msg.slice(0, 2000)];
  validate(next);
  undo.push(p);
  if (undo.length > 15) undo.shift();
  p = next;
  first = null;
  refresh(fit);
  note(msg);
}
function change(msg, fn, fit = false) {
  const next = copy(p);
  fn(next);
  commit(next, msg, fit);
}
function selected() {
  const key = $("scope").value;
  if (key === "all") throw Error("请先在「作用范围」中选择一个房间");
  return Number(key);
}
function run(fn) {
  return async () => {
    document.querySelector("main").inert = true;
    document.querySelector("header").inert = true;
    try {
      await fn();
    } catch (e) {
      note(e.message || "操作失败", true);
    } finally {
      document.querySelector("main").inert = false;
      document.querySelector("header").inert = false;
    }
  };
}
function on(id, action) {
  $(id).addEventListener("click", run(action));
}
function upload(id, action) {
  $(id).onchange = run(async () => {
    const f = $(id).files[0];
    $(id).value = "";
    if (f) await action(f);
  });
}
function syncBack() {
  if (p.source === backURL) return;
  backURL = p.source;
  back = null;
  if (!backURL) return;
  const url = backURL;
  imageFrom(url)
    .then((im) => {
      if (url === backURL) {
        back = im;
        drawMap();
      }
    })
    .catch(() => note("底图无法解码，可继续校对几何", true));
}
function objects() {
  const r = p.rooms[Number($("scope").value)],
    idx = $("placed").selectedIndex;
  const items = r?.items || [];
  options(
    $("placed"),
    items.map((f, i) => [i, i + 1 + " · " + labels[fittings.indexOf(f.kind)]]),
  );
  if (items.length)
    $("placed").selectedIndex = Math.max(0, Math.min(items.length - 1, idx));
  const current = items[$("placed").selectedIndex];
  $("u").value = current ? Math.round(current.u * 100) : "";
  $("v").value = current ? Math.round(current.v * 100) : "";
  $("angle").value = current?.angle ?? "";
  const s = { ...p.style, ...r?.style };
  $("designLegend").replaceChildren(
    ...["wall", "floor", "accent"].map((k) => {
      const d = document.createElement("span");
      d.className = "swatch";
      d.style.background = s[k];
      d.title = { wall: "墙面", floor: "地面", accent: "软装" }[k] + " " + s[k];
      return d;
    }),
    document.createTextNode(
      {
        oak: "橡木",
        walnut: "胡桃木",
        stone: "石材",
        concrete: "水泥",
        tile: "瓷砖",
      }[s.surface] +
        " · " +
        { warm: "暖光", neutral: "中性光", cool: "冷光" }[s.light],
    ),
  );
}
function refresh(fit = false) {
  $("title").textContent = p.name;
  $("stats").textContent =
    p.walls.length + " 段墙 / 门窗 · " + p.rooms.length + " 个房间";
  $("width").value = p.width;
  $("height").value = p.height;
  $("undo").disabled = !undo.length;
  const key = $("scope").value;
  options($("scope"), [
    ["all", "全屋"],
    ...p.rooms.map((r, i) => [i, i + 1 + " · " + r.name]),
  ]);
  if ([...$("scope").options].some((o) => o.value === key))
    $("scope").value = key;
  objects();
  syncBack();
  scene?.paint(p, $("cut").checked, fit);
  drawMap();
  engineHint();
  $("log").replaceChildren(
    ...(p.history.length ? p.history.slice(-5).reverse() : ["尚无修改"]).map(
      (t) => {
        const li = document.createElement("li");
        li.textContent = t;
        return li;
      },
    ),
  );
}
function show(next) {
  mode = next;
  first = null;
  const m = next === "map";
  $("map").hidden = !m;
  $("space").hidden = m;
  $("threeTools").hidden = m;
  $("editTools").hidden = !m;
  $("mapTab").setAttribute("aria-pressed", String(m));
  $("threeTab").setAttribute("aria-pressed", String(!m));
  $("gesture").textContent = m ? "底图与模型叠合" : "拖动旋转 · 滚轮缩放";
  if (m) drawMap();
  else if (!scene) note("3D 需要 WebGL 2，请启用图形加速或更换浏览器。", true);
}
function drawMap() {
  if (mode !== "map") return;
  const c = $("map"),
    w = c.clientWidth,
    h = c.clientHeight;
  if (!w || !h) return;
  const dpr = Math.min(devicePixelRatio, 2);
  c.width = Math.round(w * dpr);
  c.height = Math.round(h * dpr);
  const ctx = c.getContext("2d");
  ctx.scale(dpr, dpr);
  ctx.fillStyle = "#e9ece5";
  ctx.fillRect(0, 0, w, h);
  const dw = Math.min(w - 20, (h - 20) * p.aspect),
    dh = dw / p.aspect;
  box = { x: (w - dw) / 2, y: (h - dh) / 2, w: dw, h: dh };
  ctx.translate(box.x, box.y);
  ctx.fillStyle = "#faf9f3";
  ctx.fillRect(0, 0, dw, dh);
  if (back) {
    ctx.globalAlpha = 0.65;
    ctx.drawImage(back, 0, 0, dw, dh);
    ctx.globalAlpha = 1;
  }
  p.rooms.forEach((r, i) => {
    ctx.fillStyle = String(i) === $("scope").value ? "#779a6250" : "#afbf7a29";
    ctx.fillRect(r.x * dw, r.y * dh, r.w * dw, r.h * dh);
    ctx.fillStyle = "#27513c";
    ctx.font = "13px sans-serif";
    ctx.fillText(r.name, (r.x + r.w * 0.1) * dw, (r.y + r.h * 0.52) * dh);
  });
  for (const w of p.walls) {
    ctx.strokeStyle = { wall: "#375a47", window: "#377c9e", door: "#b18049" }[
      w.kind
    ];
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(w.x1 * dw, w.y1 * dh);
    ctx.lineTo(w.x2 * dw, w.y2 * dh);
    ctx.stroke();
  }
  if (first) {
    ctx.fillStyle = "#c35a3e";
    ctx.beginPath();
    ctx.arc(first.x * dw, first.y * dh, 5, 0, Math.PI * 2);
    ctx.fill();
  }
}
function hint() {
  first = null;
  const k = $("tool").value;
  $("roomType").hidden = k !== "room";
  $("editHint").textContent =
    k === "erase"
      ? "点击要移除的线段。"
      : k === "eraseRoom"
        ? "点击房间内部以移除该区域和家具。"
        : k === "room"
          ? "依次点击房间两个对角，按选定用途布置。"
          : "依次点击线段两端。改画门窗时，先移除原墙，再分段补墙。";
  drawMap();
}
$("tool").onchange = hint;
$("map").onclick = (e) => {
  try {
    if (!box) return;
    const rect = $("map").getBoundingClientRect(),
      x = (e.clientX - rect.left - box.x) / box.w,
      y = (e.clientY - rect.top - box.y) / box.h;
    if (x < 0 || y < 0 || x > 1 || y > 1) return;
    const kind = $("tool").value;
    if (kind === "eraseRoom") {
      const i = p.rooms.findLastIndex(
        (r) => x >= r.x && x <= r.x + r.w && y >= r.y && y <= r.y + r.h,
      );
      if (i >= 0) change("已移除房间及其家具", (q) => q.rooms.splice(i, 1));
      return;
    }
    if (kind === "erase") {
      let best = 12,
        idx = -1;
      p.walls.forEach((w, i) => {
        const dx = (w.x2 - w.x1) * box.w,
          dy = (w.y2 - w.y1) * box.h,
          px = (x - w.x1) * box.w,
          py = (y - w.y1) * box.h;
        const t = Math.max(
            0,
            Math.min(1, (px * dx + py * dy) / (dx * dx + dy * dy)),
          ),
          dist = Math.hypot(px - t * dx, py - t * dy);
        if (dist < best) {
          idx = i;
          best = dist;
        }
      });
      if (idx >= 0) change("已移除线段", (q) => q.walls.splice(idx, 1));
      return;
    }
    if (!first) {
      first = { x, y };
      drawMap();
      return;
    }
    const a = first;
    first = null;
    if (kind === "room") {
      const r = room(
        $("roomType").value,
        Math.min(a.x, x),
        Math.min(a.y, y),
        Math.abs(x - a.x),
        Math.abs(y - a.y),
      );
      furnish(r);
      change("已划定" + r.name + "并布置家具", (q) => q.rooms.push(r));
    } else
      change("已更新墙体与门窗", (q) =>
        q.walls.push({ kind, x1: a.x, y1: a.y, x2: x, y2: y }),
      );
  } catch (err) {
    first = null;
    drawMap();
    note(err.message, true);
  }
};
new ResizeObserver(drawMap).observe($("map"));
on("cancel", () => {
  first = null;
  drawMap();
});
on("threeTab", () => show("three"));
on("mapTab", () => show("map"));
on("iso", () => scene?.view());
on("top", () => scene?.view(true));
$("cut").onchange = () => scene?.paint(p, $("cut").checked, false);
on("size", () =>
  change(
    "已更新图幅宽和层高",
    (q) => {
      q.width = $("width").valueAsNumber;
      q.height = $("height").valueAsNumber;
    },
    true,
  ),
);
$("scope").onchange = () => {
  objects();
  drawMap();
};
$("placed").onchange = objects;
on("furnish", () => {
  const i = selected();
  change("已按" + $("usage").value + "重新布置该房间", (q) => {
    q.rooms[i].name = $("usage").value;
    furnish(q.rooms[i]);
  });
});
on("add", () => {
  const i = selected();
  change("已添加家具", (q) => q.rooms[i].items.push(item($("kind").value)));
});
on("remove", () => {
  const i = selected(),
    j = $("placed").selectedIndex;
  if (j < 0) throw Error("请先选择家具");
  change("已移除家具", (q) => q.rooms[i].items.splice(j, 1));
});
on("move", () => {
  const i = selected(),
    j = $("placed").selectedIndex;
  if (j < 0) throw Error("请先选择家具");
  change("已调整家具位置", (q) =>
    Object.assign(q.rooms[i].items[j], {
      u: $("u").valueAsNumber / 100,
      v: $("v").valueAsNumber / 100,
      angle: $("angle").valueAsNumber,
    }),
  );
});
function clearMedia() {
  refs = [];
  palette = null;
  $("refs").replaceChildren();
  $("clearRef").hidden = true;
}
on("clearRef", clearMedia);
upload("reference", async (file) => {
  note("正在读取参考画面…");
  const canvases = await frames(file, true),
    swatches = referencePalette(canvases);
  refs = canvases.map((c) => c.toDataURL("image/jpeg", 0.8));
  palette = swatches;
  $("refs").replaceChildren(
    ...refs.map((url, i) => {
      const im = new Image();
      im.src = url;
      im.alt = "参考画面 " + (i + 1);
      return im;
    }),
  );
  $("clearRef").hidden = false;
  note("已读入 " + refs.length + " 个参考画面，点击应用设计即可使用。");
});
async function model(mode, instruction, state, images) {
  const res = await fetch("/api/design", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ mode, instruction, state, images }),
  });
  const body = await res.json();
  if (!res.ok) throw Error(body.error || "模型请求失败");
  return body;
}
function engineHint() {
  const vision = $("engine").value === "vision";
  $("visionPlan").hidden = !vision || !p.source;
  $("reviewOption").hidden = !vision;
  $("engineHint").textContent = vision
    ? "导入户型会将底图发送给 OpenAI；应用设计会发送设计要求、场景参数和参考画面。勾选校正还会发送首版效果图。"
    : "本地支持六种风格、材质和家具调整；参考媒体用于提取配色。自由描述和材质识别可启用视觉模型。";
}
$("engine").onchange = engineHint;
async function infer(source) {
  const v = await model("plan", "识别此户型的墙段、门窗及房间。", {}, [source]);
  return {
    walls: v.walls,
    rooms: v.rooms.map((r) => {
      const shape = room(r.name, r.x, r.y, r.w, r.h);
      furnish(shape);
      return shape;
    }),
    summary: String(v.summary || "视觉识别完成").slice(0, 600),
  };
}
upload("plan", async (file) => {
  note("正在识别户型…");
  const [c] = await frames(file, false),
    source = c.toDataURL("image/jpeg", 0.87);
  const result =
    $("engine").value === "vision" ? await infer(source) : extract(c);
  const next = {
    version: 1,
    name: file.name.replace(/\.[^.]+$/, "").slice(0, 170) || "我的户型",
    width: 10,
    aspect: c.width / c.height,
    height: 2.7,
    source,
    style: { ...defaultStyle },
    walls: result.walls,
    rooms: result.rooms,
    history: [],
  };
  commit(
    next,
    (result.summary || "本地线段识别完成") +
      "。请校对墙线与房间，设置实际图幅宽。" +
      (!next.rooms.length ? "未识别到闭合房间，请使用「划定房间」。" : ""),
    true,
  );
  clearMedia();
  show("map");
});
on("visionPlan", async () => {
  note("正在重新识别底图…");
  const v = await infer(p.source);
  change(
    v.summary + "；已重新识别房间，可撤销。",
    (q) => {
      q.walls = v.walls;
      q.rooms = v.rooms;
    },
    true,
  );
  show("map");
});
function applyModel(q, result, scope) {
  if (
    !validStyle(result.style, true) ||
    !Array.isArray(result.rooms) ||
    typeof result.summary !== "string"
  )
    throw Error("模型返回格式有误，已保留原方案");
  const target = scope === "all" ? q.style : q.rooms[Number(scope)].style;
  Object.assign(target, result.style);
  if (scope === "all")
    for (const r of q.rooms)
      for (const k of Object.keys(result.style)) delete r.style[k];
  const seen = new Set();
  for (const edit of result.rooms) {
    const i = edit.index;
    if (
      !Number.isInteger(i) ||
      !q.rooms[i] ||
      seen.has(i) ||
      (scope !== "all" && String(i) !== scope) ||
      !validStyle(edit.style ?? {}, true)
    )
      throw Error("模型返回的房间或材质无效");
    seen.add(i);
    Object.assign(q.rooms[i].style, edit.style);
    if (edit.items !== undefined) q.rooms[i].items = edit.items;
  }
}
on("apply", async () => {
  const text = $("prompt").value.trim(),
    scope = $("scope").value,
    q = copy(p);
  if (!text && !refs.length) throw Error("请输入设计要求或选择参考媒体");
  let summary;
  if ($("engine").value === "vision") {
    note("正在分析空间和参考风格…");
    const { source, history, ...geometry } = q;
    const result = await model(
      "design",
      text || "根据参考画面装修选定空间。",
      { scope, geometry, recent: history.slice(-5) },
      refs,
    );
    applyModel(q, result, scope);
    validate(q);
    summary = result.summary.slice(0, 800);
    if ($("review").checked) {
      if (!scene) throw Error("校正需要 WebGL 2 渲染效果图");
      show("three");
      await new Promise((resolve) =>
        requestAnimationFrame(() => requestAnimationFrame(resolve)),
      );
      scene.paint(q, true, true);
      try {
        note("正在对照首版效果图校正材质、颜色和布局…");
        const { source, history, ...candidate } = q;
        const revision = await model(
          "review",
          text || "贴近参考画面的风格。",
          { scope, geometry: candidate, firstPass: summary },
          [scene.reviewImage(), ...refs],
        );
        applyModel(q, revision, scope);
        validate(q);
        summary += "；效果校正：" + revision.summary.slice(0, 600);
      } finally {
        scene.paint(p, $("cut").checked, true);
      }
    }
  } else {
    if (
      scope === "all" &&
      roomTypes.some(
        (t) => text.includes(t) && !q.rooms.some((r) => r.name === t),
      )
    ) {
      throw Error(
        "户型中尚未标注这个房间用途。请选择房间，在手动调整里设置用途，或直接对所选房间应用设计。",
      );
    }
    const named =
      scope === "all"
        ? q.rooms
            .map((r, i) => (text.includes(r.name) ? i : -1))
            .filter((i) => i >= 0)
        : [];
    if (named.length && new Set(named.map((i) => q.rooms[i].name)).size > 1)
      throw Error("本地模式每次处理一种房间用途，请分两次输入或启用视觉模型");
    summary = named.length
      ? named
          .map(
            (i) => q.rooms[i].name + "：" + design(q, text, String(i), palette),
          )
          .join("；")
      : design(q, text, scope, palette);
  }
  commit(
    q,
    (scope === "all" ? "全屋" : p.rooms[Number(scope)].name) + " · " + summary,
  );
  show("three");
});
function download(url, name) {
  const a = document.createElement("a");
  a.href = url;
  a.download = name;
  document.body.append(a);
  a.click();
  a.remove();
}
on("save", () => {
  const url = URL.createObjectURL(
    new Blob([JSON.stringify(p)], { type: "application/json" }),
  );
  download(url, p.name + ".json");
  setTimeout(() => URL.revokeObjectURL(url), 10000);
});
on("shot", async () => {
  if (!scene) throw Error("此浏览器缺少 WebGL 2");
  show("three");
  await new Promise((r) =>
    requestAnimationFrame(() => requestAnimationFrame(r)),
  );
  download(scene.png(), p.name + ".png");
});
upload("open", async (file) => {
  if (file.size > 6000000) throw Error("方案文件过大");
  const next = validate(JSON.parse(await file.text()));
  commit(next, "已打开保存的方案", true);
  clearMedia();
  show("three");
});
on("undo", () => {
  if (undo.length) {
    p = undo.pop();
    first = null;
    refresh(true);
    note("已撤销上一步");
  }
});
try {
  scene = viewport($("space"));
} catch {
  note("设备未启用 WebGL 2，可先在平面校对中编辑。", true);
  show("map");
}
refresh(true);
hint();
if (
  ["localhost", "127.0.0.1"].includes(location.hostname) &&
  location.protocol === "http:"
) {
  fetch("/api/status")
    .then((r) => r.json())
    .then((s) => {
      if (s.enabled) {
        const opt = $("engine").options[1];
        opt.disabled = false;
        opt.textContent = "视觉模型 · OpenAI";
      }
    })
    .catch(() => {});
}
