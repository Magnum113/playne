"""Подготовить входные GLB и текстуры в отдельном каталоге для Blender."""

import hashlib
import json
from pathlib import Path
import subprocess
from tempfile import NamedTemporaryFile

polyhaven = "https://dl.polyhaven.org/file/ph-assets/"
textures = polyhaven + "Textures/jpg/1k/asphalt_02/"
maps = {
    "asphalt.jpg": {
        "asset": textures + "asphalt_02_diff_1k.jpg",
        "sha256": "1aa5ce99f58a625c71d48cfc3e68b65ca85ccb00f39e045c0a928608a0ea25ed",
    },
    "normal.jpg": {
        "asset": textures + "asphalt_02_nor_gl_1k.jpg",
        "sha256": "42a1c381b53204e83a982db2864479a30bc127bbdeebb1006f8ee51bff099df3",
    },
    "lagoon.hdr": {
        "asset": polyhaven + "HDRIs/hdr/2k/blue_lagoon_sunny_2k.hdr",
        "sha256": "e1ac7c950733b084b6d7b4dedabf5167a11ccac5338f7cd4b348fec6ef12413c",
    },
}


def checksum(path):
    digest = hashlib.sha256()
    with path.open("rb") as f:
        for chunk in iter(lambda: f.read(1024 * 1024), b""):
            digest.update(chunk)
    return digest.hexdigest()


def download(path, item):
    print(path, flush=True)
    if path.exists():
        if checksum(path) != item["sha256"]:
            raise ValueError(f"В каталоге другой файл {path}. Выберите новый каталог для сборки.")
        return
    with NamedTemporaryFile(dir=path.parent, delete=False) as temporary:
        temp = Path(temporary.name)
    try:
        subprocess.run(
            [
                "curl",
                "--proto",
                "=https",
                "--location",
                "--fail",
                "--silent",
                "--show-error",
                "--retry",
                "3",
                "--output",
                str(temp),
                item["asset"],
            ],
            check=True,
        )
        if checksum(temp) != item["sha256"]:
            raise ValueError(f"Контрольная сумма {path} не совпадает с исходной. Проверьте источник.")
        temp.replace(path)
    finally:
        temp.unlink(missing_ok=True)


if __name__ == "__main__":
    root = Path("real")
    root.mkdir(exist_ok=True)
    items = json.loads(Path(__file__).with_name("sources.json").read_text(encoding="utf-8"))
    for key, item in items.items():
        download(root / (key + ".glb"), item)
    for name, item in maps.items():
        download(Path(name), item)
