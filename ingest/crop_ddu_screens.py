"""
crop_ddu_screens.py — the original DDU help-screen picture of each driver-display scene, cut from
the SMI En-route Troubleshooting PDF (VB/SMI/E/18), so the explorer can show it beside its redrawn
panel. The SMI prints each screen turned on its side; it is turned back to landscape here.

Needs the PDF (Documents/ is not in git). Run after ingest/ddu_scenes.json gains a scene, and
commit the images:
    python ingest/crop_ddu_screens.py
"""
import io
import json
import os
import sys

import fitz
from PIL import Image

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import build_troubleshoot as T  # noqa: E402
import doc_registry  # noqa: E402

OUT = os.path.join(T.C.ROOT, "frontend", "public", "ddu")


def main():
    scenes = T.C.load(T.SCENES)["scenes"]
    smi = T.C.load(T.MAP)["enroute"]["doc"]
    entry = next(d for d in doc_registry.REGISTRY if d["doc_id"] == smi)
    os.makedirs(OUT, exist_ok=True)
    with fitz.open(os.path.join(doc_registry.DOCUMENTS_ROOT, entry["path"])) as d:
        for sid, s in scenes.items():
            page = d[s["screen_p"] - 1]
            rects = [r for img in page.get_images(full=True) for r in page.get_image_rects(img[0])]
            if not rects:
                raise SystemExit(f"{sid}: p{s['screen_p']} has no picture")
            r = max(rects, key=lambda x: x.width * x.height)
            png = page.get_pixmap(clip=r, dpi=200).tobytes("png")
            im = Image.open(io.BytesIO(png)).rotate(-90, expand=True)   # the SMI prints it reading upwards
            path = os.path.join(OUT, f"{sid}.webp")
            im.save(path, "WEBP", quality=82)
            print(f"{sid}: p{s['screen_p']} {im.size[0]}x{im.size[1]} {os.path.getsize(path) // 1024} KB")


if __name__ == "__main__":
    main()
