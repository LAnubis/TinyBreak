#!/usr/bin/env python3
"""把 design/icons/export/master-1024.png 铺进 Capacitor android 工程的图标资源：
- mipmap-{density}/ic_launcher.png / ic_launcher_round.png = 完整图标
- mipmap-{density}/ic_launcher_foreground.png = 72% 居中 + 透明边距（自适应图标前景）
"""
import sys
from pathlib import Path

from PIL import Image

ROOT = Path(__file__).resolve().parent.parent
MASTER = ROOT / "design" / "icons" / "export" / "master-1024.png"
RES = ROOT / "android" / "app" / "src" / "main" / "res"

DENSITIES = {
    "mipmap-mdpi": 48,
    "mipmap-hdpi": 72,
    "mipmap-xhdpi": 96,
    "mipmap-xxhdpi": 144,
    "mipmap-xxxhdpi": 192,
}


def main() -> int:
    if not MASTER.exists():
        print(f"母版不存在: {MASTER}")
        return 1
    icon = Image.open(MASTER).convert("RGBA")
    # 自适应前景：图标缩至 72% 居中（系统遮罩安全区）
    fg1024 = Image.new("RGBA", (1024, 1024), (0, 0, 0, 0))
    inner = icon.resize((736, 736), Image.LANCZOS)
    fg1024.paste(inner, (144, 144), inner)

    for folder, size in DENSITIES.items():
        d = RES / folder
        if not d.exists():
            print(f"跳过（目录不存在）: {d}")
            continue
        icon.resize((size, size), Image.LANCZOS).save(d / "ic_launcher.png", "PNG", optimize=True)
        icon.resize((size, size), Image.LANCZOS).save(d / "ic_launcher_round.png", "PNG", optimize=True)
        fg1024.resize((size, size), Image.LANCZOS).save(d / "ic_launcher_foreground.png", "PNG", optimize=True)
        print(f"{folder}: {size}x{size} 完成")
    return 0


if __name__ == "__main__":
    sys.exit(main())
