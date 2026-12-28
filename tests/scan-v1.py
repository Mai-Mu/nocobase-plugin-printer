"""读取 Chromium 原版 PNG 的完整像素，不裁剪、不缩放。选装 zxing-cpp 和 Pillow。"""
from collections import Counter
import json
from pathlib import Path
import sys

from PIL import Image
import zxingcpp


def verify(directory):
    card = [
        ("Code128", "BOX-00731"),
        ("Code128", "QA-009"),
        ("Code128", "Test-A13"),
        ("Code128", "02134567"),
        ("Code39", "PART-084"),
        ("EAN13", "5901234123457"),
        ("ITF", "123456"),
        ("ITF", "12345678901231"),
        ("QRCode", "来料-仓储-001"),
        ("DataMatrix", "DM-0567X"),
    ]
    examples = {
        "SCAN": card,
        "MICRO_5X5": [("QRCode", f"{i:02}") for i in range(1, 6)],
        "MICRO_DM": [("DataMatrix", f"{i:02}") for i in range(1, 6)],
        "BOX_PRINT": [("QRCode", "BOX-001")],
        "DELIVERY_LABEL": [
            ("QRCode", "DEMO-PN-0248;202650;DEMO001;202650;000025;DEMO SERIES A;"
                       "BDEMO0012026121100042CN;Demo Plant A;DEMO-SKU-0086"),
            ("Code128", "DEMO-PN-0248000025BDEMO0012026121100042CN"),
        ],
    }
    files = {}
    for name, expected in examples.items():
        for dpi in [203, 300, 600]:
            file = f"{name}-{dpi}.png"
            with Image.open(directory / file) as image:
                codes = sorted(zxingcpp.read_barcodes(image), key=lambda v: v.position.top_left.x)
                actual = [(v.format.name, v.text) for v in codes]
            if name.startswith("MICRO_") and actual != expected:
                raise AssertionError((file, "slot order", actual, expected))
            if Counter(actual) != Counter(expected):
                raise AssertionError((file, actual, expected))
            files[file] = actual
    return {"symbols": sum(map(len, files.values())), "files": files}


if __name__ == "__main__":
    default = Path(__file__).resolve().parents[1] / ".cache/v1-proofs"
    print(json.dumps(verify(Path(sys.argv[1]) if sys.argv[1:] else default), indent=2))
