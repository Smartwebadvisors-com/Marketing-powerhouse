"""Client-scoped asset manifests and commercial-use evidence."""
import argparse
import hashlib
import json
import re
from datetime import date
from pathlib import Path

ID = re.compile(r"[a-z0-9][a-z0-9_-]{0,63}")


def job_path(root, client, job):
    if not all(isinstance(value, str) and ID.fullmatch(value) for value in (client, job)):
        raise ValueError("Use lowercase client and job identifiers")
    root = Path(root).resolve(strict=True)
    return confined(root, f"{client}/{job}", directory=True)


def confined(root, relative, directory=False):
    if not isinstance(relative, str) or "\\" in relative or ":" in relative:
        raise ValueError("Use portable relative asset paths")
    parts = relative.split("/")
    if any(part in {"", ".", ".."} for part in parts) or Path(relative).is_absolute():
        raise ValueError("Use a relative path inside the active job")
    path = root
    for part in parts:
        path = path / part
        if path.is_symlink():
            raise ValueError("Symbolic links are forbidden inside the asset workspace")
    if directory:
        exists = path.is_dir()
    else:
        exists = path.is_file()
        if exists and path.stat().st_nlink != 1:
            raise ValueError("Hard-linked assets are forbidden")
    if not exists:
        raise ValueError(f"Missing {'directory' if directory else 'file'} inside the active job")
    return path


def sha256(path):
    with path.open("rb") as stream:
        return hashlib.file_digest(stream, "sha256").hexdigest()


def audit(job_root, client, job, intended_use, as_of=None):
    as_of = as_of or date.today()
    data = json.loads(confined(job_root, "assets.json").read_text())
    if (data["client"], data["job"]) != (client, job):
        raise ValueError("Asset manifest scope differs from the active job")
    missing, reviewed = [], []
    seen = set()
    for asset in data["assets"]:
        asset_id = asset["id"]
        if not ID.fullmatch(asset_id) or asset_id in seen:
            raise ValueError("Asset IDs must be valid and unique")
        seen.add(asset_id)
        if sha256(confined(job_root, asset["path"])) != asset["sha256"]:
            raise ValueError("Asset differs from the recorded bytes")
        for field in ("source", "tool", "human_contributions"):
            if not isinstance(asset[field], str) or not asset[field].strip():
                raise ValueError(f"Record {field} for each asset")
        if asset["rights"] not in {"approved", "pending", "restricted", "denied"}:
            raise ValueError("Unknown rights status")
        scopes = asset["approved_uses"]
        if not isinstance(scopes, list) or any(not isinstance(item, str) or not item for item in scopes):
            raise ValueError("Provide approved uses as explicit identifiers")
        expires = date.fromisoformat(asset["expires"]) if asset.get("expires") else None
        evidence = asset.get("evidence")
        evidence_matches = False
        if evidence:
            evidence_matches = sha256(confined(job_root, evidence)) == asset.get("evidence_sha256")
        if (asset["rights"] != "approved" or intended_use not in scopes
                or not evidence_matches or (expires and expires < as_of)):
            missing.append(asset_id)
        reviewed.append(asset_id)
    if not reviewed:
        raise ValueError("Record the full asset inventory before commercial use")
    return {"client": client, "job": job, "use": intended_use, "assets_checked": len(reviewed),
            "status": "REVIEW" if missing else "DOCUMENTED", "assets_requiring_review": missing}


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("private_root", type=Path)
    parser.add_argument("client")
    parser.add_argument("job")
    parser.add_argument("use")
    args = parser.parse_args()
    try:
        root = job_path(args.private_root, args.client, args.job)
        result = audit(root, args.client, args.job, args.use)
        print(json.dumps(result))
        return int(result["status"] == "REVIEW")
    except (OSError, ValueError, KeyError, TypeError) as error:
        parser.exit(2, f"NOT VERIFIED: {error}\n")


if __name__ == "__main__":
    raise SystemExit(main())
