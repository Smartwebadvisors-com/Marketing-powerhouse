"""Conservative preflight for future paid evaluation. No API calls."""
from decimal import Decimal, InvalidOperation
import os
LIMIT=Decimal("10.00")
def authorize(spent, reserved, upper_bound):
    values=[Decimal(str(v)) for v in (spent,reserved,upper_bound)]
    if any(not v.is_finite() or v<0 for v in values) or values[2]<=0:
        raise ValueError("Invalid cost evidence")
    if sum(values)>LIMIT:
        raise ValueError("Cumulative budget exceeded")
    return LIMIT-sum(values)
def preflight():
    if not os.environ.get("OPENAI_API_KEY"):
        raise RuntimeError("Missing secure API credential")
    raise RuntimeError("Live execution disabled: verified pricing, durable reservations and adapter required")
if __name__=="__main__":
    preflight()
