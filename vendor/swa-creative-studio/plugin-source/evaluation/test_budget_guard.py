import unittest
from budget_guard import authorize
from decimal import Decimal
class BudgetTests(unittest.TestCase):
    def test_remaining(self):
        self.assertEqual(authorize("2","1","3"),Decimal("4"))
    def test_ceiling(self):
        self.assertEqual(authorize("9","0","1"),Decimal("0"))
    def test_over(self):
        with self.assertRaises(ValueError): authorize("9","1","0.01")
    def test_invalid(self):
        for x in ("NaN","Infinity","-1","0"):
            with self.assertRaises(ValueError): authorize("0","0",x)
