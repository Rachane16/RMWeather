from pathlib import Path
import tempfile
import unittest
from scripts.package_public import package
from scripts.sync_data import SOURCES


class RetiredRadarTests(unittest.TestCase):
    def test_collectors_keep_remaining_sources_only(self):
        self.assertNotIn('rod', SOURCES)
        self.assertTrue({'radar', 'nowcast', 'wind', 'cameras', 'water', 'weather'} <= SOURCES.keys())
        workflow = Path('.github/workflows/pages.yml').read_text()
        self.assertNotIn('sync_radargis.py', workflow)

    def test_public_artifact_excludes_retired_snapshots_images_and_adapter(self):
        retired = ('radargis-fallback/catalog.json', 'radargis-fallback/old.png',
                   'live/radargis.json', 'live/radargis/old.png',
                   'live/rod.json', 'live/radar/rod-old.png')
        remaining = ('live/wind.json', 'live/radar.json', 'live/nowcast.json',
                     'live/radar/radar-123.png', 'live/radar/nowcast-123.png')
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            (root/'assets').mkdir()
            (root/'assets/radargis.js').write_text('retired')
            (root/'assets/rainviewer-tmd.js').write_text('palette')
            for name in ('index.html', 'legacy.html'):
                (root/name).write_text('<html></html>')
            for name in retired + remaining:
                path = root/'data'/name
                path.parent.mkdir(parents=True, exist_ok=True)
                path.write_text('fixture')
            package(root, root/'output')
            for name in retired:
                self.assertFalse((root/'output/data'/name).exists(), name)
            for name in remaining:
                self.assertEqual((root/'output/data'/name).read_text(), 'fixture', name)
            self.assertFalse((root/'output/assets/radargis.js').exists())
            self.assertEqual((root/'output/assets/rainviewer-tmd.js').read_text(), 'palette')
            old = root/'output/data/live/rod.json'
            old.write_text('leftover')
            with self.assertRaisesRegex(ValueError, 'Retired radar'):
                package(root, root/'output')
