import os
from pathlib import Path
import subprocess
from tempfile import TemporaryDirectory

HERE = Path(__file__).resolve().parent
VIEWER = HERE.parent / 'viewer'
# esbuild resolves imports from the entry's ancestors; dependencies belong to viewer.
env = {**os.environ, 'NODE_PATH': str(VIEWER / 'node_modules')}
template = (HERE / 'studio.template.html').read_text(encoding='utf-8')
marker = '/*__STUDIO__*/'
if template.count(marker) != 1:
    raise ValueError('模板必须有且只有一个工作室脚本占位符')
tool = VIEWER / 'node_modules/.bin' / ('esbuild.cmd' if os.name == 'nt' else 'esbuild')
if not tool.is_file():
    raise SystemExit('请在仓库根目录运行 npm ci --prefix viewer')
bundle = subprocess.run(
    [str(tool), str(HERE / 'studio.js'), '--bundle', '--minify',
     '--format=iife', '--legal-comments=inline', '--supported:template-literal=false'],
    cwd=VIEWER, env=env, check=True, stdout=subprocess.PIPE, encoding='utf-8',
).stdout
license_text = (VIEWER / 'node_modules/three/LICENSE').read_text(encoding='utf-8')
script = '/*!\n' + license_text + '\n*/\n' + bundle
html = template.replace(marker, script.replace('</script', '<\\/script'))
target = HERE / 'studio.html'
with TemporaryDirectory(dir=HERE) as temporary:
    staged = Path(temporary) / target.name
    staged.write_bytes(html.encode('utf-8'))
    staged.replace(target)
print(target, target.stat().st_size)
