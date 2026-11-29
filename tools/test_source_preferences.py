import sys, time, unittest
from pathlib import Path
from unittest.mock import patch
sys.path.insert(0,str(Path(__file__).resolve().parent.parent))
import online_scene as scenes

class SourcePreferenceTests(unittest.TestCase):
    def test_music_preference_and_backup_are_shared_with_scheduler(self):
        calls=[]
        def draw(kind, provider):
            calls.append(provider)
            if provider=="netease":raise ValueError("NetEase offline")
            return "Apple card"
        with patch.object(scenes,"draw_provider",side_effect=draw):
            self.assertEqual("Apple card",scenes.draw("online_music","netease"))
        self.assertEqual(["netease","apple"],calls)
        self.assertEqual("netease",scenes.provider_info["online_music"]["requested"])
        self.assertIn("NetEase offline",scenes.provider_notice("online_music"))
    def test_working_music_source_does_not_query_backup(self):
        with patch.object(scenes,"draw_provider",return_value="NetEase card") as draw:
            self.assertEqual("NetEase card",scenes.draw("online_music","netease"))
            draw.assert_called_once_with("online_music","netease")
    def test_late_first_source_does_not_replace_backup(self):
        class Late:
            closed=False
            def close(self):self.closed=True
        late=Late()
        def draw(kind,provider):
            if provider=="netease":time.sleep(.10);return late
            return "fresh"
        with patch.object(scenes,"draw_provider",side_effect=draw):
            self.assertEqual("fresh",scenes.draw("online_music","netease",per_provider=.02,total=.08))
            time.sleep(.15)
        self.assertEqual("apple",scenes.provider_info["online_music"]["id"])
        self.assertTrue(late.closed)
    def test_unknown_interface_never_becomes_an_arbitrary_url(self):
        with self.assertRaisesRegex(ValueError,"接口选项无效"):
            scenes.draw("online_music","https://example.com")

if __name__=="__main__":unittest.main()
