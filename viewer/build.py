import subprocess, sys, os

os.chdir(os.path.dirname(os.path.abspath(__file__)))
r = subprocess.run(['npx', 'esbuild', 'main.js', '--bundle', '--minify', '--format=iife',
                    '--outfile=bundle.js', '--log-level=warning'], capture_output=True, text=True)
if r.returncode != 0:
    print(r.stdout, r.stderr); sys.exit(1)
tpl = open('template.html').read()
js = open('bundle.js').read().replace('</script', '<\\/script')
out = tpl.replace('/*__BUNDLE__*/', js)
os.makedirs('../dist', exist_ok=True)
open('../dist/叠墅4层立体复原.html', 'w').write(out)
print('rebuilt', len(out), 'bytes')
