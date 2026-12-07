# 水果皮肤套系预览图（第 110 轮）：每套 4 个代表果横向拼成一张透明 PNG，
# 供皮肤店卡片预览用（比单果更看得出套系调性）。
#   输入 build/app/img/fruit-{1,6,11,17}[-set].png
#   输出 build/app/img/set-<classic|candy|gold|ocean|neon>.png  (约 512×128 透明)
# 用法：<bundled-python> scripts/fruit-sets-sheet.py
import os
from PIL import Image

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
IMG = os.path.join(ROOT, 'build', 'app', 'img')
SETS = ['classic', 'candy', 'gold', 'ocean', 'neon']
PICK = [1, 6, 11, 17]
CELL = 128

for s in SETS:
    suf = '' if s == 'classic' else '-' + s
    tiles = []
    for n in PICK:
        p = os.path.join(IMG, f'fruit-{n}{suf}.png')
        if not os.path.exists(p):
            print(f'缺 {p}，跳过 {s}')
            tiles = []
            break
        im = Image.open(p).convert('RGBA')
        im = im.resize((CELL, CELL), Image.LANCZOS)
        tiles.append(im)
    if not tiles:
        continue
    canvas = Image.new('RGBA', (CELL * len(tiles), CELL), (0, 0, 0, 0))
    for i, im in enumerate(tiles):
        canvas.paste(im, (i * CELL, 0), im)
    bbox = canvas.getbbox() or (0, 0, canvas.width, canvas.height)
    canvas = canvas.crop(bbox)
    out = os.path.join(IMG, f'set-{s}.png')
    canvas.save(out, optimize=True)
    print(f'set-{s}.png: {canvas.size} {os.path.getsize(out) // 1024}KB')

# 一张总览图（docs 用）：5 套 × 4 果，浅底
prev = Image.new('RGB', (CELL * 4, CELL * 5), (240, 238, 246))
for j, s in enumerate(SETS):
    p = os.path.join(IMG, f'set-{s}.png')
    if not os.path.exists(p):
        continue
    im = Image.open(p).convert('RGBA')
    im = im.resize((CELL * 4, CELL), Image.LANCZOS)
    prev.paste(im, (0, j * CELL), im)
prev.save(os.path.join(ROOT, 'docs', '效果图-水果皮肤套系.png'))
print('done')
