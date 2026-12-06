# -*- coding: utf-8 -*-
"""蓝天大战精灵图后处理（第 97 轮）：白底抠透明 → 裁剪 → 256px RGBA 入 build/app/img/。
背景图保留不透明，缩放到 512 宽。"""
import os
from collections import deque
from PIL import Image

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
RAW = os.path.join(ROOT, 'build', 'plane-raw')
OUT = os.path.join(ROOT, 'build', 'app', 'img')
os.makedirs(OUT, exist_ok=True)


def cutout(name, size=256, thresh=232):
    img = Image.open(os.path.join(RAW, name + '.png')).convert('RGBA')
    w, h = img.size
    px = img.load()
    seen = [[False] * h for _ in range(w)]
    q = deque()
    for x in range(w):
        for y in (0, h - 1):
            q.append((x, y))
    for y in range(h):
        for x in (0, w - 1):
            q.append((x, y))
    while q:
        x, y = q.popleft()
        if x < 0 or y < 0 or x >= w or y >= h or seen[x][y]:
            continue
        r, g, b, a = px[x, y]
        if r < thresh or g < thresh or b < thresh:
            continue
        seen[x][y] = True
        px[x, y] = (r, g, b, 0)
        q.extend(((x + 1, y), (x - 1, y), (x, y + 1), (x, y - 1)))
    bbox = img.getbbox()
    if bbox:
        img = img.crop(bbox)
    scale = size / max(img.size)
    img = img.resize((max(1, int(img.width * scale)), max(1, int(img.height * scale))), Image.LANCZOS)
    canvas = Image.new('RGBA', (size, size), (0, 0, 0, 0))
    canvas.paste(img, ((size - img.width) // 2, (size - img.height) // 2), img)
    canvas.save(os.path.join(OUT, name + '.png'))
    print(f'{name}: {w}x{h} -> {size}x{size} RGBA')


def bg(name='plane-bg', width=512):
    img = Image.open(os.path.join(RAW, name + '.png')).convert('RGB')
    scale = width / img.width
    img = img.resize((width, int(img.height * scale)), Image.LANCZOS)
    img.save(os.path.join(OUT, name + '.png'))
    print(f'{name}: -> {img.width}x{img.height}')


for n in ('plane-player', 'plane-e1', 'plane-e2', 'plane-e3',
          'skin-2', 'skin-3', 'skin-4', 'skin-5', 'skin-6', 'skin-7', 'skin-8', 'skin-9'):
    if os.path.exists(os.path.join(RAW, n + '.png')):
        cutout(n)
bg()
print('done ->', OUT)
