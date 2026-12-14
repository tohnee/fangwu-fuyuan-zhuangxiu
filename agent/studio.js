import {
  demo,
  defaultStyle,
  design,
  fittings,
  labels,
  roomTypes,
  contains,
  areaOf,
  zonesOf,
  presets,
  usageOf,
  room,
  item,
  validate,
  validStyle,
} from "./model.js";
import { frames, extract, referencePalette, imageFrom } from "./media.js";
import { viewport, measure, exportGLB } from "./scene.js";
import { calibratedWidth, drawSegment } from "./plan.js";
import {
  inspectLayout,
  repairLayout,
  corners,
  suggestUses,
  stageRooms,
} from "./layout.js";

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
  redo = [],
  layout = null,
  refs = [],
  first = null,
  box = null,
  back = null,
  backURL = null,
  mode = "three",
  scene = null;
stageRooms(
  p,
  p.rooms.map((_, i) => i),
  measure,
);
const copy = (x) => structuredClone(x);
function note(message, error = false) {
  $("status").textContent = message;
  $("status").dataset.error = error;
}
function commit(next, msg, fit = false) {
  next.history = [...next.history.slice(-39), msg.slice(0, 2000)];
  validate(next);
  redo.length = 0;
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
const moreStyles = document.createElement("button");
moreStyles.id = "moreStyles";
const styleButtons = presets.map(({ name, values }) => {
  const button = document.createElement("button");
  button.dataset.preset = name;
  const swatch = document.createElement("i");
  swatch.style.background =
    "linear-gradient(115deg," +
    values.wall +
    " 39%," +
    values.floor +
    " 39% 72%," +
    values.accent +
    " 72%)";
  button.append(swatch, document.createTextNode(name));
  button.onclick = run(() => {
    const scope = $("scope").value;
    const label = scope === "all" ? "全屋" : p.rooms[Number(scope)].name;
    change(label + " · 已应用" + name + "风格", (q) =>
      design(q, name, scope, null),
    );
    showDecor();
  });
  return button;
});
$("styles").append(...styleButtons, moreStyles);
function expandStyles(expand) {
  for (const b of styleButtons.slice(5)) b.hidden = !expand;
  moreStyles.textContent = expand ? "收起 −" : "更多风格 ＋";
  moreStyles.setAttribute("aria-expanded", String(expand));
}
expandStyles(false);
moreStyles.onclick = () =>
  expandStyles(moreStyles.getAttribute("aria-expanded") !== "true");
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
  for (const b of styleButtons)
    b.setAttribute("aria-pressed", String(s.preset === b.dataset.preset));
  $("usageTools").hidden =
    $("roomSize").hidden =
    $("focus").hidden =
    $("resetScope").hidden =
      !r;
  if (r)
    $("focus").textContent =
      "聚焦 " + (Number($("scope").value) + 1) + " · " + r.name;
  if (r) {
    $("usage").value = usageOf(r.name);
    const width = p.width * r.w,
      depth = (p.width * r.h) / p.aspect;
    $("roomSize").textContent =
      (r.inferred ? "建议用途 · " : "") +
      (r.parts ? "异形外框约 " : "房间区域约 ") +
      width.toFixed(2) +
      " × " +
      depth.toFixed(2) +
      " m · " +
      ((areaOf(r) * p.width * p.width) / p.aspect).toFixed(1) +
      " m²";
  }
  $("furnitureSize").textContent = "";
  if (current) {
    const size = measure(current.kind, s);
    $("furnitureSize").textContent =
      "模型占地 " +
      size.width.toFixed(2) +
      " × " +
      size.depth.toFixed(2) +
      " m";
  }
  $("designLegend").replaceChildren(
    ...["wall", "floor", "accent"].map((k) => {
      const d = document.createElement("span");
      d.className = "swatch";
      d.style.background = s[k];
      d.title = { wall: "墙面", floor: "地面", accent: "软装" }[k] + " " + s[k];
      return d;
    }),
    document.createTextNode(
      (s.preset ? s.preset + " · " : "") +
        {
          terracotta: "赤陶砖",
          parquet: "鱼骨拼木地板",
          slate: "青砖",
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
function focusItem(b) {
  $("scope").value = String(b.room);
  objects();
  $("placed").selectedIndex = b.index;
  $("manual").open = true;
  objects();
  show("map");
}

function reportLayout() {
  layout = inspectLayout(p, measure);
  $("layout").hidden = !layout.items.length;
  $("layoutStatus").textContent = layout.total
    ? "布局检查 · " + layout.total + " 处需要核对"
    : "布局检查 · 未发现家具占地冲突";
  $("repair").hidden = $("layoutHint").hidden = !layout.total;
  $("layoutItems").replaceChildren(
    ...layout.issues.slice(0, 6).map((issue) => {
      const button = document.createElement("button");
      button.textContent = issue.message;
      button.onclick = () => focusItem(issue.items[0]);
      return button;
    }),
  );
}

on("repair", () => {
  const next = copy(p);
  const scope = $("scope").value;
  const moved = repairLayout(next, scope, measure);
  if (!moved)
    throw Error("所选范围内没有可自动移开的家具，请核对房间尺寸或手动调整。");
  commit(next, "已移动 " + moved + " 件家具，请查看布局检查结果。");
});

function refresh(fit = false) {
  $("title").textContent = p.name;
  $("stats").textContent =
    p.walls.length +
    " 段墙 / 门窗 · " +
    p.rooms.length +
    " 个房间 · " +
    p.rooms.reduce((n, r) => n + r.items.length, 0) +
    " 件陈设";
  const guesses = p.rooms.filter((r) => r.inferred).length;
  const openings = p.walls.filter((w) => w.inferred).length;
  $("assumptions").hidden = !(p.estimatedScale || guesses || openings);
  $("assumptions").textContent = [
    p.estimatedScale ? "当前比例为估算值。" : "",
    guesses ? guesses + " 处用途按面积和长宽比建议，可选房间更改。" : "",
    openings ? openings + " 处门窗按墙缝估计，请在平面校对中核实。" : "",
  ].join("");
  $("width").value = p.width;
  $("height").value = p.height;
  $("undo").disabled = !undo.length;
  $("redo").disabled = !redo.length;
  const key = $("scope").value;
  options($("scope"), [
    ["all", "全屋"],
    ...p.rooms.map((r, i) => [
      i,
      i + 1 + " · " + r.name + (r.inferred ? "（建议）" : ""),
    ]),
  ]);
  if ([...$("scope").options].some((o) => o.value === key))
    $("scope").value = key;
  objects();
  syncBack();
  reportLayout();
  paint(fit);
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
  $("gesture").textContent = m
    ? "底图与模型叠合"
    : "点击选房 · 拖动旋转 · 滚轮缩放";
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
    for (const z of zonesOf(r))
      ctx.fillRect(z.x * dw, z.y * dh, z.w * dw, z.h * dh);
    const label = zonesOf(r).reduce((a, b) => (a.w * a.h >= b.w * b.h ? a : b));
    ctx.fillStyle = "#27513c";
    ctx.font = "13px sans-serif";
    ctx.fillText(
      r.name + (r.inferred ? "?" : ""),
      (label.x + label.w * 0.1) * dw,
      (label.y + label.h * 0.52) * dh,
    );
  });
  for (const b of layout?.items ?? []) {
    const selected =
      String(b.room) === $("scope").value &&
      b.index === $("placed").selectedIndex;
    const problem = layout.flagged.has(b);
    ctx.beginPath();
    for (const [x, z] of corners(b))
      ctx.lineTo((x * dw) / p.width, (z * dh * p.aspect) / p.width);
    ctx.closePath();
    ctx.strokeStyle = selected ? "#165ea1" : problem ? "#ac4721" : "#52765e";
    ctx.lineWidth = selected ? 3 : 1;
    ctx.fillStyle = problem ? "#d75a3740" : "#879f851c";
    ctx.fill();
    ctx.stroke();
    if (selected || problem) {
      ctx.fillStyle = ctx.strokeStyle;
      ctx.fillText(
        String(b.index + 1),
        (b.x * dw) / p.width,
        (b.z * dh * p.aspect) / p.width,
      );
    }
  }
  for (const w of p.walls) {
    ctx.strokeStyle = { wall: "#375a47", window: "#377c9e", door: "#b18049" }[
      w.kind
    ];
    ctx.lineWidth = 3;
    ctx.setLineDash(w.inferred ? [6, 3] : []);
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
  $("scaleLabel").hidden = k !== "scale";
  const hints = {
    select: "点击房间选择装修范围。虚线表示估计的开口，棕色为门洞，蓝色为窗。",
    erase: "点击要移除的线段。",
    opening: "点击一段门窗线，在门洞与窗户之间切换并确认类型。",
    eraseRoom: "点击房间内部以移除该区域和家具。",
    room: "依次点击房间两个对角，按选定用途布置。",
    scale:
      "先输入实际长度，再点击底图上这段尺寸的两个端点。图幅宽包含底图留白。",
    wall: "依次点击墙段两端。",
    window: "点击同一段墙上的两个窗边，自动切墙。也可在空隙中补窗。",
    door: "点击同一段墙上的两个门边，自动切墙。也可在空隙中补门。",
  };
  $("editHint").textContent = hints[k];
  drawMap();
}
on("calibrate", () => {
  $("tool").value = "scale";
  show("map");
  hint();
  $("scaleLength").focus();
});
$("tool").onchange = hint;
$("map").onclick = (e) => {
  try {
    if (!box) return;
    const rect = $("map").getBoundingClientRect(),
      x = (e.clientX - rect.left - box.x) / box.w,
      y = (e.clientY - rect.top - box.y) / box.h;
    if (x < 0 || y < 0 || x > 1 || y > 1) return;
    const kind = $("tool").value;
    if (kind === "select") {
      chooseRoom(p.rooms.findLastIndex((r) => contains(r, x, y)));
      return;
    }
    if (kind === "eraseRoom") {
      const i = p.rooms.findLastIndex((r) => contains(r, x, y));
      if (i >= 0) change("已移除房间及其家具", (q) => q.rooms.splice(i, 1));
      return;
    }
    if (kind === "erase" || kind === "opening") {
      let best = 12,
        idx = -1;
      p.walls.forEach((w, i) => {
        if (kind === "opening" && w.kind === "wall") return;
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
      if (idx < 0) throw Error("请点在线段附近");
      if (kind === "opening")
        change("已切换门窗类型，请核对布局。", (q) => {
          const w = q.walls[idx];
          w.kind = w.kind === "door" ? "window" : "door";
          delete w.inferred;
        });
      else change("已移除线段", (q) => q.walls.splice(idx, 1));
      return;
    }
    if (kind === "scale" && !($("scaleLength").valueAsNumber > 0))
      throw Error("请先输入实际长度（米）");
    if (!first) {
      first = { x, y };
      drawMap();
      return;
    }
    const a = first;
    first = null;
    if (kind === "scale") {
      const width = calibratedWidth(
        p.aspect,
        a,
        { x, y },
        $("scaleLength").valueAsNumber,
      );
      change(
        "已标定，图幅宽为 " + width + " 米。请复核房间和家具尺寸。",
        (q) => {
          q.width = width;
          delete q.estimatedScale;
        },
        true,
      );
      return;
    }
    if (kind === "room") {
      const r = room(
        $("roomType").value,
        Math.min(a.x, x),
        Math.min(a.y, y),
        Math.abs(x - a.x),
        Math.abs(y - a.y),
      );
      change("已划定" + r.name + "并尝试布置家具", (q) => {
        q.rooms.push(r);
        validate(q);
        stageRooms(q, [q.rooms.length - 1], measure);
      });
    } else
      change("已更新墙体与门窗", (q) =>
        drawSegment(q.walls, kind, a, { x, y }, box),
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
function chooseRoom(index) {
  const r = p.rooms[index];
  $("scope").value = r ? String(index) : "all";
  objects();
  drawMap();
  note(
    r
      ? "已选 " +
          (index + 1) +
          " · " +
          r.name +
          "，接下来的风格只应用于这个房间。"
      : "已选择全屋",
  );
}
on("focus", () => scene?.view(false, selected()));
on("resetScope", () => {
  chooseRoom();
  scene?.view();
});
function paint(fit = false) {
  $("ceiling").disabled = !$("cut").checked || $("shell").checked;
  scene?.paint(
    p,
    $("cut").checked,
    fit,
    $("ceiling").checked,
    $("shell").checked,
  );
}
$("cut").onchange = $("ceiling").onchange = $("shell").onchange = () => paint();
function showDecor() {
  if ($("shell").checked) {
    $("shell").checked = false;
    paint();
  }
  if (scene && p.rooms.length) show("three");
  reveal();
}
on("size", () =>
  change(
    "已更新图幅宽和层高",
    (q) => {
      q.width = $("width").valueAsNumber;
      delete q.estimatedScale;
      q.height = $("height").valueAsNumber;
    },
    true,
  ),
);
$("scope").onchange = () => {
  objects();
  drawMap();
};
$("placed").onchange = () => {
  objects();
  drawMap();
};
on("furnish", () => {
  const i = selected();
  change("已按" + $("usage").value + "重新布置该房间", (q) => {
    q.rooms[i].name = $("usage").value;
    delete q.rooms[i].inferred;
    stageRooms(q, [i], measure);
  });
});
on("add", () => {
  const i = selected();
  change("已添加家具", (q) => q.rooms[i].items.push(item($("kind").value)));
  $("placed").selectedIndex = p.rooms[i].items.length - 1;
  objects();
  drawMap();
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
  $("referenceOptions").hidden = true;
  $("refs").replaceChildren();
  $("clearRef").hidden = true;
}
on("clearRef", clearMedia);
function selectedFrames() {
  return refs.filter((ref) => ref.checkbox.checked);
}

function updateReferenceCount() {
  const count = selectedFrames().length;
  $("referenceCount").textContent =
    "已选 " + count + " / " + refs.length + " 帧";
}

upload("reference", async (file) => {
  clearMedia();
  note("正在读取参考画面…");
  const canvases = await frames(file, true);
  refs = canvases.map((canvas, i) => {
    const url = canvas.toDataURL("image/jpeg", 0.8);
    const im = new Image();
    im.src = url;
    im.alt = "参考画面 " + (i + 1);
    const label = document.createElement("label");
    const checkbox = document.createElement("input");
    checkbox.type = "checkbox";
    checkbox.checked = true;
    checkbox.onchange = updateReferenceCount;
    label.append(checkbox, im);
    $("refs").append(label);
    return { url, canvas, checkbox };
  });
  $("clearRef").hidden = $("referenceOptions").hidden = false;
  updateReferenceCount();
  note("只使用勾选的画面。可排除片头、人物或无关场景，再应用设计。");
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
    : "本地支持 11 种风格、材质和家具调整，可从参考图或视频中取色。";
}
$("engine").onchange = engineHint;
async function infer(source) {
  const v = await model("plan", "识别此户型的墙段、门窗及房间。", {}, [source]);
  return {
    walls: v.walls,
    rooms: v.rooms.map((r) => room(r.name, r.x, r.y, r.w, r.h)),
    summary: String(v.summary || "视觉识别完成").slice(0, 600),
  };
}
function stageImport(q) {
  validate(q);
  suggestUses(q);
  const skipped = stageRooms(
    q,
    q.rooms.map((_, i) => i),
    measure,
  );
  const count = q.rooms.reduce((n, r) => n + r.items.length, 0);
  if (!q.rooms.length)
    return "未识别到闭合房间，请在平面校对中补墙或划定房间。";
  return (
    q.rooms.length +
    " 个房间，已布置 " +
    count +
    " 件陈设。" +
    (skipped ? "空间不足，跳过 " + skipped + " 件。" : "") +
    "请核实用途和门窗，并用已知尺寸标定比例。"
  );
}
function reveal() {
  if (matchMedia("(max-width:700px)").matches)
    document.querySelector(".workspace").scrollIntoView({ block: "start" });
}
$("planMobile").onclick = () => $("plan").click();
function showImported() {
  $("tool").value = p.rooms.length ? "select" : "wall";
  hint();
  show(scene && p.rooms.length ? "three" : "map");
  reveal();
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
    style: {
      ...(presets.find((s) => s.name === p.style.preset)?.values ??
        defaultStyle),
    },
    walls: result.walls,
    rooms: result.rooms,
    history: [],
  };
  // Give heavily padded plans a usable first scale. This is only a
  // preview estimate and remains labelled until the user sets a scale.
  validate(next);
  next.estimatedScale = true;
  if (next.rooms.length) {
    const xs = next.rooms.flatMap((r) => [r.x, r.x + r.w]);
    const span = Math.max(...xs) - Math.min(...xs);
    next.width = Math.max(10, Math.min(30, Math.round(90 / span) / 10));
  }
  const report = stageImport(next);
  $("shell").checked = false;
  $("scope").value = "all";
  commit(next, (result.summary || "本地建模") + " · " + report, true);
  clearMedia();
  showImported();
});
on("visionPlan", async () => {
  note("正在重新识别底图…");
  const v = await infer(p.source);
  const next = { ...copy(p), walls: v.walls, rooms: v.rooms };
  const report = stageImport(next);
  $("shell").checked = false;
  $("scope").value = "all";
  commit(next, v.summary + " · 已重新识别房间，可撤销。" + report, true);
  showImported();
});
// Only forward the editable scene data. Keep file names, the plan image
// and any extra fields in imported projects on the user's device.
function geometryForModel({ width, aspect, height, style, walls, rooms }) {
  return {
    width,
    aspect,
    height,
    style,
    walls: walls.map(({ kind, x1, x2, y1, y2 }) => ({ kind, x1, x2, y1, y2 })),
    rooms: rooms.map(({ name, x, y, w, h, parts, style, items }) => ({
      name,
      x,
      y,
      w,
      h,
      parts: parts?.map(({ x, y, w, h }) => ({ x, y, w, h })),
      style,
      items: items.map(({ kind, u, v, angle }) => ({ kind, u, v, angle })),
    })),
  };
}

function stylePatch(patch) {
  const base = presets.find((s) => s.name === patch?.preset)?.values;
  return { ...base, ...patch };
}
function applyModel(q, result, scope) {
  if (
    !validStyle(result.style, true) ||
    !Array.isArray(result.rooms) ||
    typeof result.summary !== "string"
  )
    throw Error("模型返回格式有误，已保留原方案");
  const target = scope === "all" ? q.style : q.rooms[Number(scope)].style;
  const values = stylePatch(result.style);
  Object.assign(target, values);
  if (scope === "all")
    for (const r of q.rooms)
      for (const k of Object.keys(values)) delete r.style[k];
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
    Object.assign(q.rooms[i].style, stylePatch(edit.style));
    if (edit.items !== undefined) q.rooms[i].items = edit.items;
  }
}
on("apply", async () => {
  const text = $("prompt").value.trim(),
    scope = $("scope").value,
    q = copy(p);
  const selected = selectedFrames();
  const images = selected.map((ref) => ref.url);
  const strength = Number($("referenceStrength").value);
  if (!text && !images.length) throw Error("请输入设计要求或选择参考媒体");
  let summary;
  if ($("engine").value === "vision") {
    note("正在分析空间和参考风格…");
    const geometry = geometryForModel(q);
    const result = await model(
      "design",
      text || "根据参考画面装修选定空间。",
      {
        scope,
        geometry,
        recent: q.history.slice(-5),
        referenceStrength: images.length ? strength : 0,
      },
      images,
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
      scene.paint(q, true, true, true);
      try {
        note("正在对照首版效果图校正材质、颜色和布局…");
        const candidate = geometryForModel(q);
        const revision = await model(
          "review",
          text || "贴近参考画面的风格。",
          {
            scope,
            geometry: candidate,
            firstPass: summary,
            referenceStrength: images.length ? strength : 0,
            layoutIssues: inspectLayout(q, measure).issues.map(
              (issue) => issue.message,
            ),
          },
          [scene.reviewImage(), ...images],
        );
        applyModel(q, revision, scope);
        validate(q);
        summary += "；效果校正：" + revision.summary.slice(0, 600);
      } finally {
        paint(true);
      }
    }
  } else {
    if (
      scope === "all" &&
      roomTypes.some(
        (t) =>
          text.includes(t) &&
          !q.rooms.some((r) => r.name === t || usageOf(r.name) === t),
      )
    ) {
      throw Error(
        "户型中尚未标注这个房间用途。请选择房间，设置用途，或直接对所选房间应用设计。",
      );
    }
    const palette = selected.length
      ? referencePalette(selected.map((ref) => ref.canvas))
      : null;
    const named =
      scope === "all"
        ? q.rooms
            .map((r, i) =>
              text.includes(r.name) || text.includes(usageOf(r.name)) ? i : -1,
            )
            .filter((i) => i >= 0)
        : [];
    if (
      named.length &&
      new Set(named.map((i) => usageOf(q.rooms[i].name))).size > 1
    )
      throw Error("本地模式每次处理一种房间用途，请分两次输入或启用视觉模型");
    summary = named.length
      ? named
          .map(
            (i) =>
              q.rooms[i].name +
              "：" +
              design(q, text, String(i), palette, strength / 100),
          )
          .join("；")
      : design(q, text, scope, palette, strength / 100);
  }
  commit(
    q,
    (scope === "all" ? "全屋" : p.rooms[Number(scope)].name) + " · " + summary,
  );
  showDecor();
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
on("glb", async () => {
  const shell = $("shell").checked;
  note("正在打包全层高三维模型…");
  const data = await exportGLB(p, shell);
  const url = URL.createObjectURL(
    new Blob([data], { type: "model/gltf-binary" }),
  );
  download(url, p.name + (shell ? "-建筑白模" : "-装修方案") + ".glb");
  setTimeout(() => URL.revokeObjectURL(url), 30000);
  note(
    "已生成全层高" +
      (shell ? "建筑白模" : "装修方案") +
      " GLB，未打包原始底图和修改记录。",
  );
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
  $("scope").value = "all";
  $("shell").checked = false;
  commit(next, "已打开保存的方案", true);
  clearMedia();
  showImported();
});
function restore(from, to, message) {
  if (!from.length) return;
  to.push(p);
  const next = from.pop();
  if (next.source !== p.source) clearMedia();
  p = next;
  first = null;
  refresh(true);
  note(message);
}
on("undo", () => restore(undo, redo, "已撤销上一步"));
on("redo", () => restore(redo, undo, "已重做上一步"));
try {
  scene = viewport($("space"), chooseRoom);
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
