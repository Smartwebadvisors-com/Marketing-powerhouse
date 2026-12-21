import unittest,tempfile,pathlib,sqlite3
from reservation import reserve
class ReservationTests(unittest.TestCase):
    def test_persistence(self):
        with tempfile.TemporaryDirectory() as d:
            p=pathlib.Path(d)/"budget.db"
            self.assertEqual(reserve(p,"one","6"),4000000)
            self.assertEqual(reserve(p,"two","4"),0)
            with self.assertRaises(ValueError): reserve(p,"three","0.01")
    def test_duplicate(self):
        with tempfile.TemporaryDirectory() as d:
            p=pathlib.Path(d)/"budget.db"
            reserve(p,"one","1")
            with self.assertRaises(sqlite3.IntegrityError): reserve(p,"one","1")
    def test_invalid(self):
        with tempfile.TemporaryDirectory() as d:
            for value in ("0","NaN","-1","0.0000001","11"):
                with self.assertRaises(ValueError): reserve(pathlib.Path(d)/"budget.db","one",value)
