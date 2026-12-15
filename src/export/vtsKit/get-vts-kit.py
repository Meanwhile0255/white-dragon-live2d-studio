"""Download the VTube Studio conversion kit for this export package into ./vts-kit/.

    python get-vts-kit.py

The kit is a separate project: https://github.com/BEIzzI-awa/langcore-vts-kit (MIT licence).
This script fetches one fixed release of it (about 50 KB), checks its SHA-256 and unpacks it next
to this file. It needs Python 3.9+ and nothing else, and changes nothing outside this folder.
The kit itself runs on Windows only.
"""
import hashlib
import io
import sys
import urllib.request
import zipfile
from pathlib import Path

KIT_VERSION = "0.1.0"
KIT_URL = f"https://github.com/BEIzzI-awa/langcore-vts-kit/releases/download/v{KIT_VERSION}/langcore-vts-kit-{KIT_VERSION}.zip"
KIT_SHA256 = "bd0c6ae40d25957ae33357b913bdd1d3b89e5ab1a29bb35215b274f5db371a8f"

for stream in (sys.stdout, sys.stderr):
    try:
        stream.reconfigure(encoding="utf-8", errors="replace")
    except Exception:
        pass

here = Path(__file__).resolve().parent
kit = here / "vts-kit"
if kit.exists():
    have = (kit / "VERSION").read_text(encoding="utf-8").strip() if (kit / "VERSION").is_file() else "unknown"
    if have == KIT_VERSION:
        print(f"vts-kit {KIT_VERSION} is already here. Next: read vts-kit/AGENTS.md")
        sys.exit(0)
    sys.exit(f"vts-kit/ already exists (version {have}); this package expects {KIT_VERSION}. "
             "Rename or remove that folder, then run this script again.")

print(f"downloading {KIT_URL}")
request = urllib.request.Request(KIT_URL, headers={"User-Agent": "get-vts-kit"})
try:
    with urllib.request.urlopen(request, timeout=60) as response:
        data = response.read()
except Exception as exc:
    sys.exit(f"download failed: {exc}\nCheck the network connection, or download the file by hand from\n"
             f"https://github.com/BEIzzI-awa/langcore-vts-kit/releases/tag/v{KIT_VERSION} and unzip it here.")
digest = hashlib.sha256(data).hexdigest()
if digest != KIT_SHA256:
    sys.exit(f"SHA-256 mismatch, nothing was unpacked.\n  expected {KIT_SHA256}\n  got      {digest}")

with zipfile.ZipFile(io.BytesIO(data)) as archive:
    for name in archive.namelist():
        if not name.startswith("vts-kit/") or ".." in Path(name).parts:
            sys.exit(f"unexpected path in the archive, nothing was unpacked: {name}")
    archive.extractall(here)
print(f"unpacked vts-kit {KIT_VERSION} into {kit}\nNext: read vts-kit/AGENTS.md from start to finish and follow it.")
