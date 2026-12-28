#!/usr/bin/env python3
"""生成 App 图标：手绘白板风「豆芽 + 书本」，含 maskable 与 Android adaptive 分层。"""
import math
import os
from PIL import Image, ImageDraw

BASE = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
OUT = os.path.join(BASE, 'app', 'assets', 'icons')
os.makedirs(OUT, exist_ok=True)

PAPER = (252, 250, 242)
WHITE = (255, 255, 255)
INK = (0, 0, 0)
PINK = (255, 144, 232)
YELLOW = (255, 201, 0)
TEAL = (35, 160, 148)
NOTE = (255, 224, 102)


def dotted(draw, size, step=32):
    r = max(1, size // 256)
    for y in range(step // 2, size, step):
        for x in range(step // 2, size, step):
            draw.ellipse((x - r, y - r, x + r, y + r), fill=(235, 230, 218))


def draw_bean_book(draw, s):
    """在 s×s 画布中心绘制主体（安全区 66%）。"""
    w = max(2, round(s * 0.006))
    cx, cy = s / 2, s / 2
    u = s * 0.28  # 主体半宽

    # 硬阴影底座卡片
    hw = u * 1.62
    x0, y0 = cx - hw / 2, cy - hw / 2
    off = s * 0.022
    draw.rounded_rectangle((x0 + off, y0 + off, x0 + hw + off, y0 + hw + off),
                           radius=s * 0.035, fill=INK)
    draw.rounded_rectangle((x0, y0, x0 + hw, y0 + hw),
                           radius=s * 0.035, fill=WHITE, outline=INK, width=w)

    # 打开的书本（底部）
    bw = hw * 0.76
    bh = hw * 0.30
    by = cy + hw * 0.14
    bx = cx - bw / 2
    mid = cx
    # 左页
    draw.polygon([(bx, by), (mid, by - bh * 0.16), (mid, by + bh), (bx, by + bh * 0.86)],
                 fill=PINK, outline=INK)
    # 右页
    draw.polygon([(mid, by - bh * 0.16), (bx + bw, by), (bx + bw, by + bh * 0.86), (mid, by + bh)],
                 fill=NOTE, outline=INK)
    draw.line([(mid, by - bh * 0.16), (mid, by + bh)], fill=INK, width=w)
    # 书脊描边补强
    draw.line([(bx, by), (bx, by + bh * 0.86), (mid, by + bh), (bx + bw, by + bh * 0.86), (bx + bw, by)],
              fill=INK, width=w)

    # 豆芽茎
    stem_top = cy - hw * 0.24
    stem_bot = by - bh * 0.12
    draw.line([(cx, stem_top), (cx, stem_bot)], fill=INK, width=round(w * 1.6))

    # 左叶（青）
    left = [(cx, stem_top + hw * 0.06),
            (cx - hw * 0.34, stem_top + hw * 0.02),
            (cx - hw * 0.38, stem_top - hw * 0.28),
            (cx - hw * 0.06, stem_top - hw * 0.18)]
    draw.polygon(left, fill=TEAL, outline=INK)
    draw.line(left + [left[0]], fill=INK, width=w)

    # 右叶（黄）
    right = [(cx, stem_top),
             (cx + hw * 0.34, stem_top - hw * 0.04),
             (cx + hw * 0.38, stem_top - hw * 0.32),
             (cx + hw * 0.04, stem_top - hw * 0.22)]
    draw.polygon(right, fill=YELLOW, outline=INK)
    draw.line(right + [right[0]], fill=INK, width=w)

    # 星星点缀
    sx, sy, sr = cx + hw * 0.44, cy - hw * 0.38, hw * 0.075
    pts = []
    for i in range(10):
        a = -math.pi / 2 + i * math.pi / 5
        rad = sr if i % 2 == 0 else sr * 0.45
        pts.append((sx + math.cos(a) * rad, sy + math.sin(a) * rad))
    draw.polygon(pts, fill=YELLOW, outline=INK)


def full_icon(size, path):
    img = Image.new('RGB', (size, size), PAPER)
    d = ImageDraw.Draw(img)
    dotted(d, size)
    draw_bean_book(d, size)
    img.save(path)


def maskable_icon(size, path):
    img = Image.new('RGB', (size, size), PAPER)
    d = ImageDraw.Draw(img)
    dotted(d, size)
    # safe zone 66%，主体缩小
    layer = Image.new('RGBA', (size, size), (0, 0, 0, 0))
    ld = ImageDraw.Draw(layer)
    draw_bean_book(ld, size)
    # 用 0.78 缩放居中
    inner = int(size * 0.78)
    small = layer.resize((inner, inner), Image.Resampling.LANCZOS)
    img.paste(small, ((size - inner) // 2, (size - inner) // 2), small)
    img.save(path)


def adaptive_layers(size, fg_path, bg_path):
    bg = Image.new('RGB', (size, size), PAPER)
    dotted(ImageDraw.Draw(bg), size)
    bg.save(bg_path)
    fg = Image.new('RGBA', (size, size), (0, 0, 0, 0))
    layer = Image.new('RGBA', (size, size), (0, 0, 0, 0))
    draw_bean_book(ImageDraw.Draw(layer), size)
    inner = int(size * 0.72)
    small = layer.resize((inner, inner), Image.Resampling.LANCZOS)
    fg.paste(small, ((size - inner) // 2, (size - inner) // 2), small)
    fg.save(fg_path)


if __name__ == '__main__':
    full_icon(512, os.path.join(OUT, 'icon-512.png'))
    full_icon(192, os.path.join(OUT, 'icon-192.png'))
    maskable_icon(512, os.path.join(OUT, 'icon-maskable.png'))
    adaptive_layers(512, os.path.join(OUT, 'adaptive-foreground.png'), os.path.join(OUT, 'adaptive-background.png'))
    for f in sorted(os.listdir(OUT)):
        print(f, os.path.getsize(os.path.join(OUT, f)), 'bytes')
