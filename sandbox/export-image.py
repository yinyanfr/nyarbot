#!/opt/python/bin/python
"""Export only bounded regular images below /work, without following any links."""
import base64
import io
import os
import stat
import sys
import warnings
from PIL import Image

MAX_BYTES = 10 * 1024 * 1024
Image.MAX_IMAGE_PIXELS = 16_000_000
warnings.simplefilter("error", Image.DecompressionBombWarning)


def export(path):
    parts = path.split("/")
    if parts[:2] != ["", "work"] or len(parts) < 3:
        raise ValueError("outside work")
    if any(not p or p in (".", "..") for p in parts[2:]):
        raise ValueError("invalid path")
    directory = os.open("/work", os.O_RDONLY | os.O_DIRECTORY | os.O_NOFOLLOW)
    try:
        for part in parts[2:-1]:
            child = os.open(part, os.O_RDONLY | os.O_DIRECTORY | os.O_NOFOLLOW,
                            dir_fd=directory)
            os.close(directory)
            directory = child
        fd = os.open(parts[-1], os.O_RDONLY | os.O_NOFOLLOW | os.O_NONBLOCK,
                     dir_fd=directory)
    finally:
        os.close(directory)
    with os.fdopen(fd, "rb") as source:
        info = os.fstat(source.fileno())
        if not stat.S_ISREG(info.st_mode) or info.st_size > MAX_BYTES:
            raise ValueError("invalid file")
        data = source.read(MAX_BYTES + 1)
    if len(data) > MAX_BYTES:
        raise ValueError("too large")
    with Image.open(io.BytesIO(data)) as image:
        if image.format not in ("PNG", "JPEG", "WEBP"):
            raise ValueError("unsupported format")
        width, height = image.size
        if (width * height > 16_000_000 or width + height > 10_000
                or max(width, height) > 20 * min(width, height)):
            raise ValueError("invalid dimensions")
        image.load()
        # Preserve alpha while stripping metadata inside isolation.
        output = io.BytesIO()
        pixels = image.convert("RGBA")
        pixels.info.clear()
        pixels.save(output, "PNG")
        if output.tell() > MAX_BYTES:
            raise ValueError("too large")
    return base64.b64encode(output.getvalue()).decode("ascii")


if __name__ == "__main__":
    try:
        print(export(sys.argv[1]))
    except Exception:
        sys.exit("image export rejected")
