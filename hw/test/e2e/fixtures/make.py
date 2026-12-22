#!/usr/bin/env python3
"""สร้างไฟล์ทดสอบทั้งหมดสำหรับ ShopSnap E2E (TEST-PLAN.md หัวข้อ 10 + E-4)

เรียกใช้งาน hw/app/test/fixtures/make_fixtures.py แล้วสร้างภาพเพิ่มเติม 4 ไฟล์:
  - s49w/kA_f90_d100.jpg (80x49 · TC-R4-4)
  - kA_f0_d100.jpg (60x80 · TC-R1-7)
  - kA_f100_d100.jpg (60x80 · TC-R1-7)
  - kP_f73_d150.jpg (60x80 · TC-ANS-1)
"""
from __future__ import annotations

import importlib.util
import os
import sys
from pathlib import Path


def _load_base_module():
    e2e_root = Path(__file__).resolve().parent.parent
    repo_root = e2e_root.parent.parent.parent
    base_script = repo_root / "hw" / "app" / "test" / "fixtures" / "make_fixtures.py"
    if not base_script.is_file():
        raise FileNotFoundError(f"ไม่พบ make_fixtures.py ที่ {base_script}")
    spec = importlib.util.spec_from_file_location("shopsnap_make_fixtures", base_script)
    assert spec and spec.loader
    mod = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(mod)
    return mod


def main(outdir: str) -> None:
    mod = _load_base_module()
    out_path = Path(outdir).resolve()
    out_path.mkdir(parents=True, exist_ok=True)

    # 1. สร้างชุดไฟล์มาตรฐานทั้งหมดจาก make_fixtures.py
    mod.main(str(out_path))

    # 2. สร้างไฟล์เพิ่มเติมตาม TEST-PLAN.md หัวข้อ 10
    extras: list[tuple[str, bytes]] = [
        ("s49w/kA_f90_d100.jpg", mod.jpeg(80, 49)),
        ("kA_f0_d100.jpg", mod.jpeg(60, 80)),
        ("kA_f100_d100.jpg", mod.jpeg(60, 80)),
        ("kP_f73_d150.jpg", mod.jpeg(60, 80)),
    ]
    for rel, data in extras:
        dest = out_path / rel
        dest.parent.mkdir(parents=True, exist_ok=True)
        dest.write_bytes(data)

    # 3. ตรวจยืนยันขนาดไบต์ตาม Entry E-4
    expected_sizes = {
        "size_under.png": 5_242_879,
        "size_exact.png": 5_242_880,
        "size_over.png": 5_242_881,
    }
    for name, expected in expected_sizes.items():
        actual = (out_path / name).stat().st_size
        if actual != expected:
            raise AssertionError(f"{name}: expected {expected} bytes, got {actual}")

    print(f"wrote +{len(extras)} extra fixtures to {out_path}")


if __name__ == "__main__":
    default_out = str(Path(__file__).resolve().parent / "out")
    main(sys.argv[1] if len(sys.argv) > 1 else default_out)
