from pathlib import Path
from tempfile import TemporaryDirectory
import unittest
import io
import zipfile

from worldsmith import Library, BC, EW, DATA, merge


def archive(entries):
    data = io.BytesIO()
    with zipfile.ZipFile(data, 'w') as z:
        for name, value in entries.items():
            z.writestr(name, value)
    return data.getvalue()


class ProfileTests(unittest.TestCase):
    def setUp(self):
        root = TemporaryDirectory()
        self.addCleanup(root.cleanup)
        self.profile = Path(root.name)/'Test'
        self.library = Library(root.name)
        self.veg = self.profile / DATA / 'expand_vegetation.yaml'
        self.veg.parent.mkdir(parents=True)
        self.veg.write_text('- prefab: Birch1\n')
        self.dll = self.profile / 'BepInEx/plugins/Mod/ExpandWorldData.dll'
        self.dll.parent.mkdir(parents=True)
        self.dll.write_bytes(b'fixture')
        (self.profile/EW).write_text('[Global]\nWorld data = true\n')
        self.data = archive({DATA+self.veg.name: '- prefab: Pine\n'})

    def state(self):
        return self.library.list()['profiles'][0]

    def test_standalone_spawns_detection(self):
        before = self.state()
        self.assertEqual(before['spawns']['state'], 'missing')
        dll = self.dll.with_name('ExpandWorldSpawns.dll')
        dll.write_bytes(b'fixture')
        installed = self.state()
        self.assertEqual(installed['spawns']['state'], 'installed')
        self.assertNotEqual(before['stamp'], installed['stamp'])
        dll.rename(dll.with_suffix('.dll.old'))
        self.assertEqual(self.state()['spawns']['state'], 'disabled')

    def test_location_options(self):
        (self.profile/EW).write_text('[Data]\nLocation data = Off\nScale location altitude requirement = true\nRandom locations = true\n')
        item = self.state()
        self.assertTrue(item['scaleLocations'])
        self.assertTrue(item['randomLocations'])
        self.assertEqual(item['flags']['Location data'], 'Off')

    def post(self, state):
        return self.library.handle('/apply', dict(profile='Test',mode='yaml',stamp=state['stamp'],
                                                  revision=state['revision']),self.data)

    def test_external_edit_blocks_apply(self):
        before = self.state()
        self.veg.write_text('- prefab: ExternalEdit\n')
        with self.assertRaisesRegex(ValueError, 'changed outside'):
            self.post(before)
        self.assertIn('ExternalEdit', self.veg.read_text())
        self.assertFalse((self.profile/'Worldsmith').exists())

    def test_yaml_only_preserves_cfg_and_has_backup(self):
        result = self.post(self.state())
        with zipfile.ZipFile(self.profile/result['backup']) as z:
            self.assertIn(b'Birch1', z.read(DATA+self.veg.name))
        self.assertEqual(self.veg.read_text(), '- prefab: Pine\n')
        self.assertFalse((self.profile / BC).exists())
        self.assertEqual(self.post(self.state())['count'], 0)

    def test_disabled_dll_cannot_write(self):
        self.dll.rename(self.dll.with_suffix('.dll.old'))
        state = self.state()
        self.assertEqual(state['ew']['state'], 'disabled')
        with self.assertRaisesRegex(ValueError,'Expand World Data'):
            self.post(state)
        self.assertIn('Birch1',self.veg.read_text())

    def test_merge_preserves_comments_and_other_versions(self):
        out = merge('[00 BetterContinents.Global]\nEnabled = false\n# hello\n[00 BetterContinents.Debug]\nEnabled = false\n',
                    {'00 BetterContinents.Debug':{'Enabled':'true'}})
        self.assertIn(b'Enabled = false\n# hello',out)
        self.assertTrue(out.endswith(b'Enabled = true\n'))


if __name__ == '__main__':
    unittest.main()
