import subprocess
from pathlib import Path

HERE = Path(__file__).resolve().parent
template = (HERE / 'template.html').read_text(encoding='utf-8')
marker = '/*__BUNDLE__*/'
if template.count(marker) != 1:
    raise ValueError('模板必须包含唯一的脚本占位符')

bundle = subprocess.run(
    ['npm', 'exec', '--offline', '--', 'esbuild', 'main.js', '--bundle',
     '--minify', '--format=iife', '--log-level=warning'],
    cwd=HERE, check=True, stdout=subprocess.PIPE, encoding='utf-8',
).stdout
out = template.replace(marker, bundle.replace('</script', '<\\/script')).encode('utf-8')
dest = HERE.parent / 'dist' / '叠墅4层立体复原.html'
dest.parent.mkdir(exist_ok=True)
dest.write_bytes(out)
print('rebuilt', len(out), 'bytes')
