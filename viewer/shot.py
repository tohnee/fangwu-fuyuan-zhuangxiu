import asyncio, sys
from playwright.async_api import async_playwright
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
HTML = (ROOT / "dist" / "叠墅4层立体复原.html").as_uri()
SHOTS = [
    # name, query, w, h
    ("01_overview", "view=iso", 1600, 1000),
    ("02_exploded", "view=iso&explode=0.55", 1600, 1000),
    ("03_top_all", "view=top&labels=0", 1400, 1400),
    ("04_plan_F1", "view=top&levels=F1&plan=1&labels=0&tint=0&ui=0", 1200, 1200),
    ("05_plan_F2", "view=top&levels=F2&plan=1&labels=0&tint=0&ui=0", 1200, 1200),
    ("06_plan_B1", "view=top&levels=B1&plan=1&labels=0&tint=0&ui=0", 1200, 1200),
    ("07_plan_B2", "view=top&levels=B2&plan=1&labels=0&tint=0&ui=0", 1200, 1200),
    ("08_section", "view=iso&cut=1&cutDir=x&cutPos=0.34&labels=1", 1600, 1000),
    ("08b_section_side", "view=side&cut=1&cutDir=x&cutPos=0.34&labels=1", 1400, 1000),
    ("13_select", "view=iso&sel=F1:6&explode=0.3", 1600, 1000),
    ("09_level_B2", "view=top&levels=B2&labels=1&ui=0", 1100, 1100),
    ("10_level_B1", "view=top&levels=B1&labels=1&ui=0", 1100, 1100),
    ("11_level_F1", "view=top&levels=F1&labels=1&ui=0", 1100, 1100),
    ("12_level_F2", "view=top&levels=F2&labels=1&ui=0", 1100, 1100),
]


async def main():
    only = sys.argv[1:] if len(sys.argv) > 1 else None
    async with async_playwright() as p:
        b = await p.chromium.launch(
            args=[
                "--use-gl=angle",
                "--use-angle=swiftshader",
                "--enable-unsafe-swiftshader",
                "--ignore-gpu-blocklist",
            ]
        )
        for name, q, w, h in SHOTS:
            if only and name not in only:
                continue
            pg = await b.new_page(
                viewport={"width": w, "height": h}, device_scale_factor=1, offline=True
            )
            errs = []
            pg.on("console", lambda m: errs.append(m.text) if m.type == "error" else None)
            pg.on("pageerror", lambda e: errs.append("PAGEERR " + str(e)))
            await pg.goto(HTML + "?" + q)
            await pg.wait_for_function("window.__ready===true", timeout=90000)
            await pg.evaluate("window.__paused=true; window.renderOnce(); window.renderOnce()")
            await pg.wait_for_timeout(400)
            (ROOT / "docs").mkdir(exist_ok=True)
            await pg.screenshot(path=ROOT / "docs" / (name + ".png"), timeout=60000)
            print(name, "errors:", errs[:3])
            await pg.close()
            if errs:
                raise RuntimeError((name, errs))
        await b.close()


asyncio.run(main())
