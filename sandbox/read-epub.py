#!/opt/python/bin/python
"""Print bounded EPUB metadata and chapter text; no extraction or external fetching."""
import json
import sys
import zipfile
from bs4 import BeautifulSoup
from ebooklib import ITEM_DOCUMENT, epub

# Stay below the broker's 24,000-byte combined stdout/stderr limit.
MAX_OUTPUT_BYTES = 23000


def bound_output(result):
    def output_size():
        # Include the CLI's trailing newline and JSON escaping overhead.
        return len(json.dumps(result, ensure_ascii=False).encode("utf-8")) + 1

    if output_size() <= MAX_OUTPUT_BYTES:
        return result
    result["truncated"] = True
    fields = ([(result["metadata"], key) for key in result["metadata"]]
              + [(result["chapters"], i) for i in range(len(result["chapters"]))])
    # Preserve metadata and earlier chapters before later chapter text.
    for container, key in reversed(fields):
        text = container[key]
        container[key] = ""
        if output_size() > MAX_OUTPUT_BYTES:
            continue
        low, high = 0, len(text)
        while low < high:
            middle = (low + high + 1) // 2
            container[key] = text[:middle]
            if output_size() <= MAX_OUTPUT_BYTES:
                low = middle
            else:
                high = middle - 1
        container[key] = text[:low]
        return result
    raise ValueError("EPUB output structure exceeds byte budget")


def read_epub(path, max_chars=20000):
    with zipfile.ZipFile(path) as archive:
        items = archive.infolist()
        if (len(items) > 1000
                or sum(item.file_size for item in items) > 128 * 1024 * 1024
                or any(item.file_size > 64 * 1024 * 1024 for item in items)):
            raise ValueError("EPUB expanded size exceeded")
    book = epub.read_epub(path, options={"ignore_ncx": True})
    metadata = {}
    remaining = max_chars
    for field in ("title", "creator", "language"):
        value = book.get_metadata("DC", field)
        text = str(value[0][0]) if value else ""
        metadata[field] = text[:remaining]
        remaining -= len(metadata[field])
    chapters = []
    truncated = False
    by_id = {item.id: item for item in book.get_items_of_type(ITEM_DOCUMENT)}
    for item_id, _linear in book.spine:
        item = by_id.get(item_id)
        if item is None:
            continue
        soup = BeautifulSoup(item.get_content(), "html.parser")
        for tag in soup(["script", "style"]):
            tag.decompose()
        text = soup.get_text(" ", strip=True)
        if len(text) > remaining:
            truncated = True
        chapters.append(text[:remaining])
        remaining -= len(chapters[-1])
        if remaining <= 0:
            truncated = True
            break
    return bound_output({"metadata": metadata, "chapters": chapters, "truncated": truncated})


if __name__ == "__main__":
    if len(sys.argv) != 2:
        sys.exit("usage: read-epub FILE")
    try:
        print(json.dumps(read_epub(sys.argv[1]), ensure_ascii=False))
    except Exception:
        sys.exit("EPUB rejected or parsing failed")
