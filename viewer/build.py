import subprocess, sys, os, base64, json
from pathlib import Path
from PIL import Image

os.chdir(os.path.dirname(os.path.abspath(__file__)))
plans = {}
config = json.loads(Path("../pipeline/config.json").read_text())
geom = json.loads(Path("geom.json").read_text())
for lv in config["levels"]:
    path = Path("..") / lv["image"]
    frame = geom["meta"]["plans"][lv["id"]]
    with Image.open(path) as im:
        if im.size != (frame["width"], frame["height"]):
            sys.exit("原图尺寸已变，请先重新生成几何")
        mime = Image.MIME[im.format]
    plans[lv["id"]] = f"data:{mime};base64," + base64.b64encode(path.read_bytes()).decode()
Path("plans.json").write_text(json.dumps(plans, separators=(",", ":")))
r = subprocess.run(
    [
        "./node_modules/.bin/esbuild",
        "main.js",
        "--bundle",
        "--minify",
        "--format=iife",
        "--outfile=bundle.js",
        "--log-level=warning",
    ],
    capture_output=True,
    text=True,
)
if r.returncode != 0:
    print(r.stdout, r.stderr)
    sys.exit(1)
tpl = open("template.html").read()
js = open("bundle.js").read().replace("</script", "<\\/script")
out = tpl.replace("/*__BUNDLE__*/", js)
os.makedirs("../dist", exist_ok=True)
open("../dist/叠墅4层立体复原.html", "w").write(out)
print("rebuilt", len(out), "bytes")
