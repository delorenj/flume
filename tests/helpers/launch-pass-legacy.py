#!/usr/bin/env python3
"""Legacy launch-only --check contract: polish is an unknown mode, read as steady.

A reduced fixture of the pre-polish deployed driver's declaration reader. It deliberately
exercises the old driver's successful JSON response, rather than a missing/broken driver.
"""
import json
import sys
from pathlib import Path

repo = Path(sys.argv[sys.argv.index("--repo") + 1])
raw = (repo / ".launch.yaml").read_text()
mode = next((line.partition(":")[2].strip().lower() for line in raw.splitlines() if line.startswith("mode:")), "steady")
mode = mode if mode in ("launch", "live", "steady") else "steady"
print(json.dumps({"path": str(repo / ".launch.yaml"), "mode": mode, "active": mode == "launch", "error": ""}))
