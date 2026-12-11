import json
from pathlib import Path
import shutil
import subprocess
import sys
import tempfile
import unittest

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / 'pipeline'))
from levels import aligned


class FloorContract(unittest.TestCase):
    def test_reorder(self):
        levels = [{'id': 'A'}, {'id': 'B'}]
        self.assertEqual(aligned(levels, levels[::-1]), list(zip(levels, levels)))

    def test_bad_ids(self):
        levels = [{'id': 'A'}, {'id': 'B'}]
        for bad in (levels[:1], levels + levels[:1], [], [{}]):
            for left, right in ((bad, levels), (levels, bad)):
                with self.assertRaises((ValueError, KeyError)):
                    aligned(left, right)


class Pipeline(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.root = Path(tmp.name)
        self.pipe = self.root / 'pipeline'
        self.viewer = self.root / 'viewer'
        self.pipe.mkdir()
        self.viewer.mkdir()
        for src in (ROOT / 'pipeline').glob('*.py'):
            shutil.copy(src, self.pipe)
        shutil.copy(ROOT / 'pipeline/config.json', self.pipe)
        (self.root / 'plans').symlink_to(ROOT / 'plans', target_is_directory=True)

    def run_script(self, script, check=True):
        return subprocess.run([sys.executable, str(script)], check=check,
                              capture_output=True, text=True)

    def test_failures_leave_both_inputs_untouched(self):
        paths = [self.pipe / 'geom.json', self.viewer / 'geom.json']
        for path in paths:
            path.write_bytes(b'stale')
        for generator in ('raise SystemExit(1)', 'pass',
                          "import sys; open(sys.argv[-1], 'w').write('{}')"):
            (self.pipe / 'plan2model.py').write_text(generator)
            result = self.run_script(self.pipe / 'compare.py', check=False)
            self.assertNotEqual(result.returncode, 0)
            self.assertEqual(result.stdout, '')
            self.assertEqual([p.read_bytes() for p in paths], [b'stale'] * 2)

    def test_compare_then_package_merge(self):
        self.run_script(self.pipe / 'plan2model.py')
        paths = [self.pipe / 'geom.json', self.viewer / 'geom.json']
        merge = paths[0].read_bytes()
        self.assertEqual(json.loads(merge)['meta']['wall_source'], 'merge')
        self.run_script(self.pipe / 'compare.py')
        self.assertEqual([p.read_bytes() for p in paths], [merge, merge])
        for filename in ('build.py', 'main.js', 'template.html', 'plans.json', 'package.json'):
            shutil.copy(ROOT / 'viewer' / filename, self.viewer)
        (self.viewer / 'node_modules').symlink_to(ROOT / 'viewer/node_modules', target_is_directory=True)
        self.run_script(self.viewer / 'build.py')
        html = next((self.root / 'dist').glob('*.html')).read_text()
        self.assertIn('wall_source:"merge"', html)
        self.assertNotIn('/*__BUNDLE__*/', html)
