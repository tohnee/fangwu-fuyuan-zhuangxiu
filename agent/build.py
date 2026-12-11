import os
from pathlib import Path
import subprocess

HERE = Path(__file__).resolve().parent
VIEWER = HERE.parent / 'viewer'
# esbuild resolves imports from the entry's ancestors; dependencies belong to viewer.
env = {**os.environ, 'NODE_PATH': str(VIEWER / 'node_modules')}
bundle = subprocess.run([str(VIEWER / 'node_modules/.bin/esbuild'), str(HERE / 'studio.js'),
                         '--bundle', '--minify', '--format=iife', '--legal-comments=inline'],
                        cwd=VIEWER, env=env, check=True, capture_output=True).stdout.decode()
template = (HERE / 'studio.template.html').read_text(encoding='utf-8')
target = HERE / 'studio.html'
license_text = (VIEWER / 'node_modules/three/LICENSE').read_text(encoding='utf-8')
bundle = '/*!\n' + license_text + '\n*/\n' + bundle
target.write_text(template.replace('/*__STUDIO__*/', bundle.replace('</script', '<\\/script')), encoding='utf-8')
print(target, target.stat().st_size)
