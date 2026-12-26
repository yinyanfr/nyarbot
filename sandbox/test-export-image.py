import importlib.machinery
import importlib.util
import base64
import io
import os
from pathlib import Path
import tempfile
import unittest
from unittest.mock import patch
from PIL import Image, ImageDraw, PngImagePlugin

loader = importlib.machinery.SourceFileLoader(
    "export_image", os.environ.get("EXPORT_IMAGE_SCRIPT", "/usr/local/bin/export-image"))
spec = importlib.util.spec_from_loader(loader.name, loader)
module = importlib.util.module_from_spec(spec)
loader.exec_module(module)


class ExportTest(unittest.TestCase):
    def test_regular_images_and_path_boundaries(self):
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            Image.new("RGB", (32, 32), "orange").save(root / "cat.png")
            Image.new("RGB", (1000, 1)).save(root / "wide.png")
            (root / "link.png").symlink_to(root / "cat.png")
            (root / "dirlink").symlink_to(root, target_is_directory=True)
            os.mkfifo(root / "pipe")
            original = os.open

            def open_work(path, *args, **kwargs):
                return original(tmp if path == "/work" else path, *args, **kwargs)

            with patch.object(module.os, "open", side_effect=open_work):
                self.assertTrue(base64.b64decode(module.export("/work/cat.png")).startswith(b"\x89PNG\r\n\x1a\n"))
                for path in ("/etc/passwd", "/work/../cat.png", "/work//cat.png",
                             "/work/link.png", "/work/dirlink/cat.png",
                             "/work/pipe", "/work/wide.png", "/work"):
                    with self.subTest(path=path), self.assertRaises((ValueError, OSError)):
                        module.export(path)

    def test_png_export_preserves_transparent_black_drawing_and_strips_metadata(self):
        with tempfile.TemporaryDirectory() as tmp:
            path = Path(tmp) / "drawing.png"
            image = Image.new("RGBA", (32, 32), (0, 0, 0, 0))
            ImageDraw.Draw(image).line((2, 2, 29, 29), fill=(0, 0, 0, 255), width=3)
            image.putpixel((0, 1), (12, 34, 56, 128))
            metadata = PngImagePlugin.PngInfo()
            metadata.add_text("private-note", "must not be exported")
            image.save(path, pnginfo=metadata)
            original = os.open

            def open_work(path, *args, **kwargs):
                return original(tmp if path == "/work" else path, *args, **kwargs)

            with patch.object(module.os, "open", side_effect=open_work):
                data = base64.b64decode(module.export("/work/drawing.png"))
            with Image.open(io.BytesIO(data)) as exported:
                self.assertEqual(exported.format, "PNG")
                self.assertEqual(exported.mode, "RGBA")
                self.assertEqual(exported.tobytes(), image.tobytes())
                self.assertEqual(exported.getpixel((0, 0)), (0, 0, 0, 0))
                self.assertEqual(exported.getpixel((2, 2)), (0, 0, 0, 255))
                self.assertNotIn("private-note", exported.info)


if __name__ == "__main__":
    unittest.main()
