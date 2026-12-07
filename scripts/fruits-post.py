# 水果精灵图后处理（第 61 轮；第 110 轮扩展为真·套系）。
# build/fruit-raw/fruit-N.png            → build/app/img/fruit-N.png          （classic 默认皮肤）
# build/fruit-raw/fruit-N-<set>.png      → build/app/img/fruit-N-<set>.png    （candy/gold/ocean/neon）
# 白底去底（四角泛洪，保果内白色高光）→ 裁切留白 → 等比居中放入 256×256 RGBA。
# 用法：<bundled-python> scripts/fruits-post.py [classic|candy|gold|ocean|neon|all]
import os
import sys
import numpy as np
from PIL import Image, ImageDraw, ImageFilter

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
RAW = os.path.join(ROOT, 'build', 'fruit-raw')
DST = os.path.join(ROOT, 'build', 'app', 'img')
SIZE = 256
SETS = ['candy', 'gold', 'ocean', 'neon']
os.makedirs(DST, exist_ok=True)

want = sys.argv[1] if len(sys.argv) > 1 else 'all'


def process(src, dst):
    img = Image.open(src).convert('RGB')
    w, h = img.size
    # 四角泛洪把白底染成品红（角落非白则跳过该角，防误伤果实）
    key = (255, 0, 255)
    for corner in [(0, 0), (w - 1, 0), (0, h - 1), (w - 1, h - 1)]:
        px = img.getpixel(corner)
        if min(px) > 200 and max(px) - min(px) < 30:
            ImageDraw.floodfill(img, corner, key, thresh=42)
    rgba = img.convert('RGBA')
    arr = np.array(rgba)
    key_mask = (arr[:, :, 0] == 255) & (arr[:, :, 1] == 0) & (arr[:, :, 2] == 255)
    arr[key_mask] = (0, 0, 0, 0)
    rgba = Image.fromarray(arr, 'RGBA')
    # 裁到非透明外接框
    bbox = rgba.getbbox()
    if bbox:
        rgba = rgba.crop(bbox)
    # 边缘羽化 1px 去白边
    alpha = rgba.getchannel('A').filter(ImageFilter.GaussianBlur(0.8))
    rgba.putalpha(alpha)
    # 等比放入 256×256 画布（长边撑满）
    w2, h2 = rgba.size
    scale = SIZE / max(w2, h2)
    rgba = rgba.resize((max(1, round(w2 * scale)), max(1, round(h2 * scale))), Image.LANCZOS)
    canvas = Image.new('RGBA', (SIZE, SIZE), (0, 0, 0, 0))
    canvas.paste(rgba, ((SIZE - rgba.width) // 2, (SIZE - rgba.height) // 2), rgba)
    canvas.save(dst, optimize=True)
    print(f'{os.path.basename(dst)}: {w}x{h} -> {canvas.size} {os.path.getsize(dst) // 1024}KB')


if want in ('all', 'classic'):
    for n in range(1, 18):
        src = os.path.join(RAW, f'fruit-{n}.png')
        if not os.path.exists(src):
            print(f'fruit-{n}: 缺原图，跳过')
            continue
        process(src, os.path.join(DST, f'fruit-{n}.png'))

for s in SETS:
    if want not in ('all', s):
        continue
    for n in range(1, 18):
        src = os.path.join(RAW, f'fruit-{n}-{s}.png')
        if not os.path.exists(src):
            print(f'fruit-{n}-{s}: 缺原图，跳过')
            continue
        process(src, os.path.join(DST, f'fruit-{n}-{s}.png'))

print('done')
