#!/usr/bin/env python3
"""Install the pinned Kohaku AIVMX; no third-party Python dependencies."""

import hashlib
import os
from pathlib import Path
import sys
import tempfile
import urllib.request

MODEL_UUID = "22e8ed77-94fe-4ef2-871f-a86f94e9a579"
SHA256 = "3f5c08b52bb8a64efd361268580c81510f96c927cd6905aa7dbae6851333270a"
URL = f"https://api.aivis-project.com/v1/aivm-models/{MODEL_UUID}/download?model_type=AIVMX"
MAX_BYTES = 320 * 1024 * 1024


def install(directory: Path, source: Path | None = None) -> Path:
    directory.mkdir(parents=True, exist_ok=True)
    destination = directory / f"{MODEL_UUID}.aivmx"
    if destination.exists():
        with destination.open("rb") as existing:
            if hashlib.file_digest(existing, "sha256").hexdigest() == SHA256:
                return destination
        raise ValueError("Existing model differs; refusing to overwrite it")
    temporary = None
    try:
        with tempfile.NamedTemporaryFile(dir=directory, suffix=".partial", delete=False) as output:
            temporary = Path(output.name)
            digest = hashlib.sha256()
            size = 0
            stream = source.open("rb") if source else urllib.request.urlopen(URL, timeout=60)
            with stream:
                while chunk := stream.read(1024 * 1024):
                    size += len(chunk)
                    if size > MAX_BYTES:
                        raise ValueError("Model exceeds download limit")
                    digest.update(chunk)
                    output.write(chunk)
            if digest.hexdigest() != SHA256:
                raise ValueError("SHA-256 mismatch; download this pinned version manually")
        os.chmod(temporary, 0o644)
        # link is atomic and refuses to overwrite a file created concurrently.
        os.link(temporary, destination)
        return destination
    finally:
        if temporary:
            temporary.unlink(missing_ok=True)


if __name__ == "__main__":
    if len(sys.argv) not in (2, 3):
        sys.exit("Usage: python3 tools/install-kohaku.py MODELS_DIRECTORY [MANUAL_FILE.aivmx]")
    try:
        print(install(Path(sys.argv[1]), Path(sys.argv[2]) if len(sys.argv) == 3 else None))
    except (OSError, ValueError) as error:
        sys.exit(f"Model not installed: {error}")
