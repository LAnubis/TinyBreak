# 《单词秘境》素材后处理：build/word-raw/ → build/app/img/word/
# 用法：<bundled-python> scripts/word-assets-post.py
# 三类管线：
#   背景 word-bg-*       → 等比压到 720 宽直接入 build/app/img/word/
#   角色/装备/图标        → 白底四角泛洪去底 → 裁切羽化 → 等比入方画布（精灵/装备 384，图标 128）
#   特效 word-fx-*       → 黑底亮度转 alpha → 2×2 切帧 → 每帧 256 画布（additive 光效）
# 另生成总预览拼图 build/selftest/shots/word-assets-preview.png
import os
import numpy as np
from PIL import Image, ImageDraw, ImageFilter, ImageFont

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
RAW = os.path.join(ROOT, 'build', 'word-raw')
DST = os.path.join(ROOT, 'build', 'app', 'img', 'word')
PREVIEW = os.path.join(ROOT, 'build', 'selftest', 'shots', 'word-assets-preview.png')
os.makedirs(DST, exist_ok=True)
os.makedirs(os.path.dirname(PREVIEW), exist_ok=True)

BG_W = 720
SPRITE_SIZE = 384
ICON_SIZE = 128
FRAME_SIZE = 256

# 暗色怪物/装备身上的纯白块 → 雾蓝（这些精灵没有合法纯白部件，定向染色安全）
TINT_WHITE = {'word-mob-wraith.png', 'word-mob-gargoyle.png', 'word-mob-shade.png', 'word-boss-skull.png', 'word-equip-amulet.png'}

# (原图名, 输出模式, 目标尺寸/参数)
ITEMS = [
    ('word-bg-map.png', 'bg', BG_W),
    ('word-bg-battle.png', 'bg', BG_W),
    ('word-bg-chest.png', 'bg', BG_W),
    ('word-hero-idle.png', 'cut', SPRITE_SIZE),
    ('word-hero-attack.png', 'cut', SPRITE_SIZE),
    ('word-mob-wraith.png', 'cut', SPRITE_SIZE),
    ('word-mob-gargoyle.png', 'cut', SPRITE_SIZE),
    ('word-mob-shade.png', 'cut', SPRITE_SIZE),
    ('word-boss-skull.png', 'cut', SPRITE_SIZE),
    ('word-boss-golem.png', 'cut', SPRITE_SIZE),
    ('word-boss-lich.png', 'cut', SPRITE_SIZE),
    ('word-equip-sword.png', 'cut', SPRITE_SIZE),
    ('word-equip-amulet.png', 'cut', SPRITE_SIZE),
    ('word-equip-boots.png', 'cut', SPRITE_SIZE),
    ('word-icon-heart.png', 'cut', ICON_SIZE),
    ('word-icon-gem.png', 'cut', ICON_SIZE),
    ('word-fx-slash.png', 'fx', FRAME_SIZE),
    ('word-fx-hit.png', 'fx', FRAME_SIZE),
    ('word-fx-spell.png', 'fx', FRAME_SIZE),
    ('word-fx-open.png', 'fx', FRAME_SIZE),
]


def fit_canvas(rgba, size):
    w2, h2 = rgba.size
    scale = size / max(w2, h2)
    rgba = rgba.resize((max(1, round(w2 * scale)), max(1, round(h2 * scale))), Image.LANCZOS)
    canvas = Image.new('RGBA', (size, size), (0, 0, 0, 0))
    canvas.paste(rgba, ((size - rgba.width) // 2, (size - rgba.height) // 2), rgba)
    return canvas


def process_bg(src, dst, width):
    img = Image.open(src).convert('RGB')
    h = round(img.height * width / img.width)
    img = img.resize((width, h), Image.LANCZOS)
    img.save(dst, optimize=True)
    print(f'{os.path.basename(dst)}: bg {width}x{h} {os.path.getsize(dst) // 1024}KB')
    return Image.open(dst).convert('RGB').resize((160, 240))


def process_cut(src, dst, size, tint_white=False):
    img = Image.open(src).convert('RGB')
    w, h = img.size
    key = (255, 0, 255)
    for corner in [(0, 0), (w - 1, 0), (0, h - 1), (w - 1, h - 1)]:
        px = img.getpixel(corner)
        if min(px) > 200 and max(px) - min(px) < 30:
            ImageDraw.floodfill(img, corner, key, thresh=42)
    rgba = img.convert('RGBA')
    arr = np.array(rgba)
    key_mask = (arr[:, :, 0] == 255) & (arr[:, :, 1] == 0) & (arr[:, :, 2] == 255)
    arr[key_mask] = (0, 0, 0, 0)
    if tint_white:
        white_mask = (arr[:, :, 0] > 242) & (arr[:, :, 1] > 242) & (arr[:, :, 2] > 242) & (arr[:, :, 3] > 0)
        arr[white_mask, 0] = 198
        arr[white_mask, 1] = 222
        arr[white_mask, 2] = 238
    rgba = Image.fromarray(arr, 'RGBA')
    bbox = rgba.getbbox()
    if bbox:
        rgba = rgba.crop(bbox)
    alpha = rgba.getchannel('A').filter(ImageFilter.GaussianBlur(0.8))
    rgba.putalpha(alpha)
    canvas = fit_canvas(rgba, size)
    canvas.save(dst, optimize=True)
    print(f'{os.path.basename(dst)}: cut {size} {os.path.getsize(dst) // 1024}KB')
    return canvas.resize((128, 128), Image.LANCZOS)


def process_fx(src, dst_prefix, size):
    """黑底亮度转 alpha，2×2 切帧，每帧 trim 后放入 size 画布。"""
    img = Image.open(src).convert('RGB')
    arr = np.array(img).astype(np.float32)
    luma = arr.max(axis=2)                       # additive 光效取最大通道
    a = np.clip((luma - 8) * 1.35, 0, 255).astype(np.uint8)
    rgba = np.dstack([arr.astype(np.uint8), a])
    sheet = Image.fromarray(rgba, 'RGBA')
    w, h = sheet.size
    fw, fh = w // 2, h // 2
    thumbs = []
    for i, (x, y) in enumerate([(0, 0), (fw, 0), (0, fh), (fw, fh)], 1):
        frame = sheet.crop((x, y, x + fw, y + fh))
        bbox = frame.getbbox()
        if bbox:
            frame = frame.crop(bbox)
        canvas = fit_canvas(frame, size)
        dst = f'{dst_prefix}-{i}.png'
        canvas.save(dst, optimize=True)
        thumbs.append(canvas.resize((128, 128), Image.LANCZOS))
    print(f'{os.path.basename(dst_prefix)}-1..4.png: fx 4 frames {size}')
    return thumbs


# ── 处理全部 ──
tiles = []   # (预览缩略图, 标签)
for name, mode, param in ITEMS:
    src = os.path.join(RAW, name)
    if not os.path.exists(src):
        print(f'{name}: 缺原图，跳过')
        continue
    if mode == 'bg':
        thumb = process_bg(src, os.path.join(DST, name), param)
        tiles.append((thumb, name.replace('word-', '').replace('.png', '')))
    elif mode == 'cut':
        thumb = process_cut(src, os.path.join(DST, name), param, tint_white=name in TINT_WHITE)
        tiles.append((thumb, name.replace('word-', '').replace('.png', '')))
    else:
        prefix = os.path.join(DST, name.replace('.png', ''))
        thumbs = process_fx(src, prefix, param)
        for j, t in enumerate(thumbs, 1):
            tiles.append((t, name.replace('word-fx-', 'fx-').replace('.png', '') + f'-{j}'))

# ── 主题插画（B5 卡面背景）：raw/theme-*.png → 480 宽 ──
import glob

for src in sorted(glob.glob(os.path.join(RAW, 'theme-*.png'))):
    name = os.path.basename(src)
    dst = os.path.join(DST, name)
    img = Image.open(src).convert('RGB')
    w = 480
    img = img.resize((w, round(img.height * w / img.width)), Image.LANCZOS)
    img.save(dst, optimize=True)
    print(f'{name}: theme bg {img.width}x{img.height} {os.path.getsize(dst) // 1024}KB')

# ── 总预览拼图 ──
if tiles:
    try:
        font = ImageFont.truetype('C:\\Windows\\Fonts\\arial.ttf', 12)
    except Exception:
        font = ImageFont.load_default()
    cols = 6
    cell = 148
    rows = (len(tiles) + cols - 1) // cols
    sheet = Image.new('RGB', (cols * cell, rows * cell), (20, 26, 46))
    draw = ImageDraw.Draw(sheet)
    for i, (thumb, label) in enumerate(tiles):
        x, y = (i % cols) * cell, (i // cols) * cell
        sheet.paste(thumb, (x + 10, y + 6), thumb if thumb.mode == 'RGBA' else None)
        draw.text((x + 6, y + cell - 18), label, fill=(200, 210, 230), font=font)
    sheet.save(PREVIEW, optimize=True)
    print(f'预览拼图 → {PREVIEW}')
print('done')
