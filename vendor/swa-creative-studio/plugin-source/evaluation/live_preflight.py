"""Local environment checks only; no network or paid calls."""
import os, pathlib, sys
def check():
    if not os.environ.get("OPENAI_API_KEY"):
        raise RuntimeError("API credential unavailable")
    raw=os.environ.get("CREATIVE_EVAL_LEDGER")
    if not raw:
        raise RuntimeError("Persistent ledger path required")
    p=pathlib.Path(raw)
    if not p.is_absolute() or not p.is_file():
        raise RuntimeError("Existing absolute ledger path required")
    if not os.access(p,os.R_OK|os.W_OK):
        raise RuntimeError("Ledger must be readable and writable")
    print("Local credential and ledger path checks passed; API not contacted.")
if __name__=="__main__":
    try: check()
    except RuntimeError as e:
        print(str(e),file=sys.stderr)
        sys.exit(1)
