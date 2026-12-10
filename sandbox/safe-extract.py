#!/opt/python/bin/python
"""Bounded ZIP/TAR extraction inside the offline worker. Never recursively unpack."""
import os
from pathlib import Path, PurePosixPath
import shutil
import stat
import sys
import tarfile
import tempfile
import zipfile

MAX_FILES = 1000
MAX_FILE_BYTES = 64 * 1024 * 1024
MAX_TOTAL_BYTES = 128 * 1024 * 1024


def extract(source, workdir="/work"):
    # Always a new directory. No caller-controlled destination or existing links.
    destination = Path(tempfile.mkdtemp(prefix="extracted-", dir=workdir))
    count = total = 0

    def copy(name, declared_size, is_directory, open_member):
        nonlocal count, total
        count += 1
        parts = PurePosixPath(name).parts
        root_directory = is_directory and name in (".", "./")
        if (count > MAX_FILES or (not parts and not root_directory) or len(parts) > 20
                or len(name) > 500 or "\\" in name or ":" in name
                or any(ord(c) < 32 for c in name)
                or name.startswith("/") or ".." in parts):
            raise ValueError("Invalid archive path or too many entries")
        if declared_size < 0 or declared_size > MAX_FILE_BYTES:
            raise ValueError("Archive member too large")
        target = destination.joinpath(*parts)
        if is_directory:
            target.mkdir(parents=True, exist_ok=True)
            return
        if total + declared_size > MAX_TOTAL_BYTES:
            raise ValueError("Archive expanded size exceeded")
        target.parent.mkdir(parents=True, exist_ok=True)
        flags = os.O_WRONLY | os.O_CREAT | os.O_EXCL | os.O_NOFOLLOW
        with open_member() as src, os.fdopen(os.open(target, flags, 0o600), "wb") as out:
            size = 0
            while True:
                chunk = src.read(64 * 1024)
                if not chunk:
                    break
                size += len(chunk)
                total += len(chunk)
                if size > MAX_FILE_BYTES or total > MAX_TOTAL_BYTES:
                    raise ValueError("Archive expanded size exceeded")
                out.write(chunk)

    try:
        if zipfile.is_zipfile(source):
            with zipfile.ZipFile(source) as archive:
                for item in archive.infolist():
                    mode = item.external_attr >> 16
                    if stat.S_IFMT(mode) not in (0, stat.S_IFREG, stat.S_IFDIR):
                        raise ValueError("Archive links and special files are forbidden")
                    copy(item.filename, item.file_size, item.is_dir(),
                         lambda item=item: archive.open(item))
        else:
            with tarfile.open(source, "r|*") as archive:
                for item in archive:
                    if not (item.isfile() or item.isdir()):
                        raise ValueError("Archive links and special files are forbidden")
                    copy(item.name, item.size, item.isdir(),
                         lambda item=item: archive.extractfile(item))
        return destination
    except BaseException:
        shutil.rmtree(destination)
        raise


if __name__ == "__main__":
    if len(sys.argv) != 2:
        sys.exit("usage: safe-extract ARCHIVE (ZIP/TAR only)")
    try:
        print(extract(sys.argv[1]))
    except Exception:
        sys.exit("Archive rejected or extraction failed")
