"""Validate portable layout packs without fetching remote content."""
import argparse
from pathlib import Path
import sys

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))
import layout_pack

parser = argparse.ArgumentParser(description=__doc__)
parser.add_argument("files", nargs="+", type=Path)
args = parser.parse_args()
errors = 0
for path in args.files:
    try:
        pack = layout_pack.parse(path.read_bytes())
        print(f"OK {path}: {pack['name']} ({', '.join(pack['templates'])})")
    except Exception as error:
        errors += 1
        print(f"FAIL {path}: {error}", file=sys.stderr)
sys.exit(1 if errors else 0)
