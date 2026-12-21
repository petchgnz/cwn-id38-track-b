#!/usr/bin/env python3
"""Test fixtures for ShopSnap mock mode (TEST-DATA.md §1–§3).

Library use (smoke.py):
    jpeg(w=60, h=80), png(w=60, h=80), sized_png(size, w=60, h=80),
    FAKE_JPG, PDF_BYTES, MB5, R1_CASES, R2_CASES, R3_CASES, R4_CASES, G7_MOCK_CASES.

CLI:
    python3 test/fixtures/make_fixtures.py [outdir]
    Writes every named file of TEST-DATA §1–§3 (the 5 MB files are generated, never committed).
"""
from __future__ import annotations

import io
import os
import struct
import sys
import zlib

from PIL import Image, ImageDraw

_CACHE: dict[tuple[str, int, int], bytes] = {}

MB5 = 5 * 1024 * 1024  # 5,242,880 bytes (G2 exact boundary)
FAKE_JPG = b"not a real jpeg"
PDF_BYTES = b"%PDF-1.4\n1 0 obj\n<<>>\nendobj\ntrailer\n<<>>\n%%EOF\n"


def _make_img(w: int = 60, h: int = 80) -> Image.Image:
    """Deterministic RGB product-like image of exact pixel dimensions (w x h)."""
    img = Image.new("RGB", (w, h), (235, 238, 245))
    draw = ImageDraw.Draw(img)
    pad_x = max(2, w // 6)
    pad_y = max(2, h // 6)
    draw.rectangle([pad_x, pad_y, max(pad_x + 1, w - pad_x - 1), max(pad_y + 1, h - pad_y - 1)], fill=(65, 85, 130))
    return img


def jpeg(w: int = 60, h: int = 80) -> bytes:
    key = ("jpg", w, h)
    if key not in _CACHE:
        buf = io.BytesIO()
        _make_img(w, h).save(buf, "JPEG", quality=85)
        _CACHE[key] = buf.getvalue()
    return _CACHE[key]


def png(w: int = 60, h: int = 80) -> bytes:
    key = ("png", w, h)
    if key not in _CACHE:
        buf = io.BytesIO()
        _make_img(w, h).save(buf, "PNG")
        _CACHE[key] = buf.getvalue()
    return _CACHE[key]


def sized_png(size: int, w: int = 60, h: int = 80) -> bytes:
    """Valid PNG (w x h) with a valid tEXt chunk before IEND so total size == `size` bytes (TEST-DATA §3)."""
    base = png(w, h)
    iend = base[-12:]
    assert iend[4:8] == b"IEND", "unexpected PNG layout"
    prefix = base[:-12]
    # Inserting 1 chunk adds 4 (len) + 4 (type) + len(data) + 4 (crc) = 12 + len(data) bytes
    data_len = size - len(base) - 12
    assert data_len >= 4, f"target size {size} too small for base PNG ({len(base)} B)"
    chunk_type = b"tEXt"
    chunk_data = b"pad\x00" + (b"A" * (data_len - 4))
    crc = zlib.crc32(chunk_type + chunk_data) & 0xFFFFFFFF
    chunk = struct.pack(">I", len(chunk_data)) + chunk_type + chunk_data + struct.pack(">I", crc)
    out = prefix + chunk + iend
    assert len(out) == size
    return out


# ---------------------------------------------------------------------------
# Rule test cases from TEST-DATA.md §1
# ---------------------------------------------------------------------------

# (filename, expected_status, expected_conf_pct)
R1_CASES: list[tuple[str, str, int]] = [
    ("kA_f49_d100.jpg", "ALERT", 49),
    ("kA_f50_d100.jpg", "WARN", 50),
    ("kA_f51_d100.jpg", "WARN", 51),
    ("kA_f79_d100.jpg", "WARN", 79),
    ("kA_f80_d100.jpg", "OK", 80),
    ("kA_f81_d100.jpg", "OK", 81),
]

# (filename, expected_status, expected_desc_len)
R2_CASES: list[tuple[str, str, int]] = [
    ("kA_f90_d19.jpg", "WARN", 19),
    ("kA_f90_d20.jpg", "OK", 20),
    ("kA_f90_d21.jpg", "OK", 21),
    ("kA_f90_d199.jpg", "OK", 199),
    ("kA_f90_d200.jpg", "OK", 200),
    ("kA_f90_d201.jpg", "WARN", 201),
]

# (filename, expected_status, expected_category)
R3_CASES: list[tuple[str, str, str]] = [
    ("kP_f90_d100.jpg", "WARN", "Personal Care"),
    ("kA_f90_d100.jpg", "OK", "Apparel"),
    ("kC_f90_d100.jpg", "OK", "Accessories"),
    ("kF_f90_d100.jpg", "OK", "Footwear"),
]

# (filename, width, height, expected_short_side, expected_status)
R4_CASES: list[tuple[str, int, int, int, str]] = [
    ("kA_f90_d100.jpg", 49, 80, 49, "INVALID"),
    ("kA_f90_d100.jpg", 50, 80, 50, "OK"),
    ("kA_f90_d100.jpg", 51, 80, 51, "OK"),
]

# (filename, width, height, fmt, expected_status, expected_category, expected_conf_pct)
G7_MOCK_CASES: list[tuple[str, int, int, str, str, str, int]] = [
    ("kP_f40_d100.jpg", 60, 80, "jpg", "ALERT", "Personal Care", 40),
    ("kA_f40_d100.jpg", 49, 80, "jpg", "INVALID", "Apparel", 40),
    ("kP_f90_d19.jpg", 60, 80, "jpg", "WARN", "Personal Care", 90),
    ("shirt.jpg", 60, 80, "jpg", "OK", "Apparel", 90),
    ("kA_f80_d100_a.jpg", 60, 80, "jpg", "OK", "Apparel", 80),
    ("kC_f79_d100.png", 60, 80, "png", "WARN", "Accessories", 79),
]


def main(out: str) -> None:
    os.makedirs(out, exist_ok=True)
    written = 0

    def write(relpath: str, data: bytes) -> None:
        nonlocal written
        full = os.path.join(out, relpath)
        os.makedirs(os.path.dirname(full), exist_ok=True)
        with open(full, "wb") as f:
            f.write(data)
        written += 1

    for name, _, _ in R1_CASES:
        write(name, jpeg())
    for name, _, _ in R2_CASES:
        write(name, jpeg())
    for name, _, _ in R3_CASES:
        write(name, jpeg())
    for name, w, h, s, _ in R4_CASES:
        write(os.path.join(f"s{s}", name), jpeg(w, h))
    for name, w, h, fmt, _, _, _ in G7_MOCK_CASES:
        write(name, png(w, h) if fmt == "png" else jpeg(w, h))

    # G1 batch size (01..31)
    for n in range(1, 32):
        write(f"kA_f90_d100_{n:02d}.jpg", jpeg())

    # G2 size & magic bytes
    write("size_under.png", sized_png(MB5 - 1))
    write("size_exact.png", sized_png(MB5))
    write("size_over.png", sized_png(MB5 + 1))
    write("fake.jpg", FAKE_JPG)
    write("doc.pdf", PDF_BYTES)

    # G3 urgent (u1..u6)
    for i in range(1, 7):
        write(f"kA_f90_d100_u{i}.jpg", jpeg())

    # G4 4:1 ordering (n01..n10, u01..u10)
    for i in range(1, 11):
        write(f"kA_f90_d100_n{i:02d}.jpg", jpeg())
        write(f"kA_f90_d100_u{i:02d}.jpg", jpeg())

    # G5 retries
    for suffix in ("good", "fail2", "poison"):
        write(f"kA_f90_d100_{suffix}.jpg", jpeg())

    # V15–V16 load balancing & failover
    for i in range(1, 31):
        write(f"kA_f90_d100_lb{i:02d}.jpg", jpeg())
    for i in range(1, 21):
        write(f"kA_f90_d100_fo{i:02d}.jpg", jpeg())

    print(f"wrote {written} files to {out}")


if __name__ == "__main__":
    main(sys.argv[1] if len(sys.argv) > 1 else os.path.join(os.path.dirname(__file__), "out"))
