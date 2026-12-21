import sqlite3
from contextlib import closing
from decimal import Decimal
LIMIT=10000000
def reserve(path, request_id, upper_bound):
    d=Decimal(str(upper_bound))
    if not d.is_finite() or d<=0 or d>10 or d*1000000!=int(d*1000000):
        raise ValueError("Invalid upper bound")
    amount=int(d*1000000)
    with closing(sqlite3.connect(path,isolation_level=None)) as db, db:
        db.execute("CREATE TABLE IF NOT EXISTS reservations (id TEXT PRIMARY KEY, amount INTEGER NOT NULL CHECK(amount>0))")
        db.execute("BEGIN IMMEDIATE")
        total=db.execute("SELECT COALESCE(SUM(amount),0) FROM reservations").fetchone()[0]
        if total+amount>LIMIT:
            raise ValueError("Budget exhausted")
        db.execute("INSERT INTO reservations VALUES (?,?)",(request_id,amount))
        db.commit()
        return LIMIT-total-amount
