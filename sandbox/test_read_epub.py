"""Regression tests for the EPUB reader."""
import importlib.util
import json
from pathlib import Path
import subprocess
import sys
import tempfile
import unittest
from ebooklib import epub

spec = importlib.util.spec_from_file_location(
    "read_epub", Path(__file__).with_name("read-epub.py"))
module = importlib.util.module_from_spec(spec)
spec.loader.exec_module(module)


class EpubTests(unittest.TestCase):
    def test_cli_output_fits_broker_byte_budget(self):
        with tempfile.TemporaryDirectory() as directory:
            path = Path(directory, "book.epub")
            for text in ("中文正文" * 6000, '😀"\\' * 8000):
                with self.subTest(text=text[:4]):
                    book = epub.EpubBook()
                    book.set_identifier("byte-budget")
                    book.set_title("测试书")
                    book.set_language("zh")
                    chapters = []
                    for index, content in enumerate(("第一章", text)):
                        chapter = epub.EpubHtml(title=str(index),
                                               file_name=f"{index}.xhtml")
                        chapter.content = f"<p>{content}</p>"
                        book.add_item(chapter)
                        chapters.append(chapter)
                    book.add_item(epub.EpubNav())
                    book.add_item(epub.EpubNcx())
                    book.toc = chapters
                    book.spine = chapters
                    epub.write_epub(str(path), book)
                    completed = subprocess.run(
                        [sys.executable, "-B", str(Path(module.__file__)), str(path)],
                        capture_output=True, check=True)
                    self.assertLessEqual(len(completed.stdout), module.MAX_OUTPUT_BYTES)
                    self.assertLess(len(completed.stdout) + len(completed.stderr), 24000)
                    result = json.loads(completed.stdout)
                    self.assertTrue(result["truncated"])
                    self.assertEqual(result["metadata"]["title"], "测试书")
                    self.assertEqual(result["chapters"][0], "第一章")
                    self.assertTrue(text.startswith(result["chapters"][1]))
                    self.assertGreater(len(result["chapters"][1]), 0)

    def test_metadata_spine_order_and_text_budget(self):
        with tempfile.TemporaryDirectory() as directory:
            path = Path(directory, "book.epub")
            book = epub.EpubBook()
            book.set_identifier("test")
            book.set_title("测试书")
            book.set_language("zh")
            book.add_author("作者")
            one = epub.EpubHtml(title="One", file_name="one.xhtml")
            one.content = "<h1>第一章</h1><p>正文</p><script>不应输出</script>"
            two = epub.EpubHtml(title="Two", file_name="two.xhtml")
            two.content = "<p>第二章</p>"
            book.add_item(two)
            book.add_item(one)
            book.add_item(epub.EpubNav())
            book.add_item(epub.EpubNcx())
            book.toc = [one, two]
            book.spine = [one, two]
            epub.write_epub(str(path), book)
            result = module.read_epub(path)
            self.assertEqual(result["metadata"]["title"], "测试书")
            self.assertEqual(result["metadata"]["creator"], "作者")
            self.assertIn("第一章", result["chapters"][0])
            self.assertIn("第二章", result["chapters"][1])
            self.assertNotIn("不应输出", "".join(result["chapters"]))
            self.assertFalse(result["truncated"])
            limited = module.read_epub(path, max_chars=12)
            self.assertTrue(limited["truncated"])
            self.assertLessEqual(sum(map(len, limited["metadata"].values()))
                                 + sum(map(len, limited["chapters"])), 12)

    def test_invalid_file(self):
        with tempfile.TemporaryDirectory() as directory:
            path = Path(directory, "bad.epub")
            path.write_text("not an EPUB")
            with self.assertRaises(Exception):
                module.read_epub(path)


if __name__ == "__main__":
    unittest.main()
