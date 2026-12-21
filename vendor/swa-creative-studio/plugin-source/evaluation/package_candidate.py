"""Build and validate a reproducible one-plugin archive."""
import argparse
import json
from pathlib import Path
import re
from zipfile import ZIP_DEFLATED, ZipFile, ZipInfo

import yaml

ROOT = Path(__file__).resolve().parents[1]
SCHEMA = "https://agent-plugins.org/schemas/1.0.0/plugin.schema.json"
COMPONENTS = (".codex-plugin", "skills", "evaluation")


def included(path):
    relative = path.relative_to(ROOT)
    if any(part == "__pycache__" for part in relative.parts):
        return False
    return path.is_file() and (
        relative.as_posix() == "plugin.json" or
        relative.parts[0] in COMPONENTS and path.suffix in {".py", ".md", ".yaml", ".json", ".txt"}
    )


def validate(files):
    manifest = json.loads(files["plugin.json"])
    legacy = json.loads(files[".codex-plugin/plugin.json"])
    assert manifest["$schema"] == SCHEMA, "Unknown portable manifest schema"
    assert re.fullmatch(r"[a-z0-9](?:[a-z0-9.-]{0,62}[a-z0-9])?", manifest["name"])
    assert "--" not in manifest["name"] and ".." not in manifest["name"]
    assert re.fullmatch(r"(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)(?:-rc\.[1-9]\d*)?",
                        manifest["version"])
    for field in ("name", "version", "description", "author"):
        assert manifest[field] == legacy[field], f"Manifest mismatch for {field}"
    interface = manifest["extensions"]["com.openai"]["interface"]
    assert interface["capabilities"] == ["skills"]
    for key, value in interface.items():
        assert legacy["interface"][key] == value, f"Interface mismatch for {key}"
    assert legacy["skills"] == "./skills"
    skills = set()
    for path, payload in files.items():
        if path.endswith(".json"):
            json.loads(payload)
        if path.endswith(".yaml"):
            agent = yaml.safe_load(payload)
            assert isinstance(agent, dict)
            if "interface" in agent:
                for key in ("display_name", "short_description"):
                    assert isinstance(agent["interface"][key], str) and agent["interface"][key].strip()
        if not path.endswith("/SKILL.md"):
            continue
        parts = path.split("/")
        assert len(parts) == 3 and parts[0] == "skills"
        assert len(payload) <= 1024 * 1024
        opening, metadata, body = payload.decode("utf-8").split("---", 2)
        assert not opening and body.strip()
        skill = yaml.safe_load(metadata)
        assert skill["name"] == parts[1] and skill["name"] not in skills
        assert isinstance(skill["description"], str) and skill["description"].strip()
        for reference in re.findall(r"\b(?:references|scripts)/[a-zA-Z0-9_.-]+\.(?:md|py|json)", body):
            assert f"skills/{parts[1]}/{reference}" in files, f"Missing {reference}"
        skills.add(skill["name"])
    assert skills == {"creative-director"}
    from runner import plan
    fixtures = json.loads(files["evaluation/fixtures.json"])
    assert len(plan(fixtures)) == 45


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("output", type=Path)
    args = parser.parse_args()
    source = {p.relative_to(ROOT).as_posix(): p.read_bytes()
              for p in sorted(ROOT.rglob("*")) if included(p)}
    validate(source)
    with ZipFile(args.output, "x", compression=ZIP_DEFLATED) as archive:
        for name, payload in source.items():
            entry = ZipInfo(name)
            entry.external_attr = 0o100644 << 16
            archive.writestr(entry, payload, compress_type=ZIP_DEFLATED, compresslevel=9)
    with ZipFile(args.output) as archive:
        assert archive.testzip() is None
        assert archive.namelist() == list(source)
        extracted = {name: archive.read(name) for name in archive.namelist()}
        assert extracted == source
        validate(extracted)
    print(f"Validated {len(source)} files in {args.output.name}")


if __name__ == "__main__":
    main()
