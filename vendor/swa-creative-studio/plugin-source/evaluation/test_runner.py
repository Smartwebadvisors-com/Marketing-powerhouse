import unittest, json, pathlib, copy
from runner import plan, summarize
class LedgerTests(unittest.TestCase):
    def setUp(self):
        self.manifest=json.loads(pathlib.Path(__file__).with_name("fixtures.json").read_text())
    def test_plan(self):
        rows=plan(self.manifest)
        self.assertEqual(len(rows),45)
        self.assertEqual(len({(r["scenario"],r["run"]) for r in rows}),45)
        self.assertEqual(summarize(rows),{"planned":45,"not_run":45,"recorded":0})
    def test_duplicate(self):
        self.manifest["scenarios"][1]["id"]=self.manifest["scenarios"][0]["id"]
        with self.assertRaises(ValueError): plan(self.manifest)
    def test_wrong_count(self):
        self.manifest["runs_per_scenario"]=2
        with self.assertRaises(ValueError): plan(self.manifest)
    def test_fixture_modes(self):
        rows=plan(self.manifest)
        self.assertEqual(sum(r["mode"]=="fixture-required" for r in rows),12)
        self.assertEqual(sum(r["mode"]=="nonimage" for r in rows),6)
    def test_print_orientation(self):
        self.assertAlmostEqual(min(1536/36,1024/24),42.6666667)
        self.assertEqual((36*300,24*300),(10800,7200))
if __name__=="__main__": unittest.main()
