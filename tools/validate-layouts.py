"""Validate portable layout packs without fetching remote content."""
import argparse
from pathlib import Path
import sys
import json
import subprocess

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))
import layout_pack

parser = argparse.ArgumentParser(description=__doc__)
parser.add_argument("files", nargs="+", type=Path)
args = parser.parse_args()
# Alias files remain valid import links after catalog deduplication.
subprocess.run([sys.executable, str(Path(__file__).with_name("sync-layout-aliases.py"))], check=True)
errors = 0
for path in args.files:
    try:
        raw = path.read_bytes()
        data = json.loads(raw.decode("utf-8-sig"))
        if path.resolve() == Path("layouts/catalog.json").resolve():
            subprocess.run(["node", "tools/build-layout-catalog.mjs", "--check"], check=True)
            print(f"OK {path}")
            continue
        if data.get("boardVersion") == 1 or any("history" in t.get("sources", []) for t in data.get("templates", {}).values()):
            result = subprocess.run(["node", "tools/validate-board.mjs", str(path)], capture_output=True, text=True, encoding="utf-8", check=True)
            pack = json.loads(result.stdout)
        else:
            pack = layout_pack.parse(raw)
        print(f"OK {path}: {pack['name']} ({', '.join(pack['templates'])})")
    except Exception as error:
        errors += 1
        print(f"FAIL {path}: {error}", file=sys.stderr)
sys.exit(1 if errors else 0)
