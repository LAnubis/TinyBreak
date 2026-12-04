#!/usr/bin/env python3
"""碎片小盒 · 图标密度导出脚本
用法：
  1) 先用无头 Chrome 渲染 1024px 母版：
     chrome --headless=new --disable-gpu --hide-scrollbars --force-device-scale-factor=1 \
       --window-size=1024,1024 --screenshot=design/icons/export/master-1024.png \
       file:///.../design/icons/icon-a-export.html
  2) python scripts/export-icons.py   # 从母版缩放出全部密度（LANCZOS）
说明：直接按小窗口渲染小图存在空白渲染问题，母版缩放管线稳定且抗锯齿更好。
"""
import sys
from pathlib import Path

from PIL import Image

ROOT = Path(__file__).resolve().parent.parent
EXPORT = ROOT / "design" / "icons" / "export"
MASTER = EXPORT / "master-1024.png"

# Android legacy mipmap 密度 + 商店主图
SIZES = {
    "ic_launcher_mdpi_48.png": 48,
    "ic_launcher_hdpi_72.png": 72,
    "ic_launcher_xhdpi_96.png": 96,
    "ic_launcher_xxhdpi_144.png": 144,
    "ic_launcher_xxxhdpi_192.png": 192,
    "store_icon_512.png": 512,
}


def main() -> int:
    if not MASTER.exists():
        print(f"母版不存在: {MASTER}（先按脚本头注释渲染）")
        return 1
    img = Image.open(MASTER).convert("RGBA")
    if img.size != (1024, 1024):
        print(f"母版尺寸异常: {img.size}，应为 1024x1024")
        return 1
    for name, size in SIZES.items():
        out = EXPORT / name
        img.resize((size, size), Image.LANCZOS).save(out, "PNG", optimize=True)
        print(f"{name}: {size}x{size} -> {out.stat().st_size} bytes")
    return 0


if __name__ == "__main__":
    sys.exit(main())
