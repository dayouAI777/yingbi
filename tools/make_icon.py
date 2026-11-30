# -*- coding: utf-8 -*-
"""用 Python 标准库生成一枚金色硬币风格的 PNG 图标，无第三方依赖。"""
import math, struct, zlib, os, sys

def make_png(size, path):
    w = h = size
    cx = cy = size / 2
    R = size * 0.46
    # 背景色（深蓝）+ 硬币金属色
    bg = (11, 16, 32)
    light = (255, 246, 207)
    gold = (255, 210, 94)
    deep = (224, 160, 32)
    dark = (166, 106, 8)
    ink = (107, 67, 0)

    def mix(a, b, t):
        t = max(0.0, min(1.0, t))
        return tuple(int(a[i] + (b[i] - a[i]) * t) for i in range(3))

    def metal(t):
        # t: 0..1 由左上到右下的光照梯度
        if t < 0.40:
            return mix(light, gold, t / 0.40)
        elif t < 0.78:
            return mix(gold, deep, (t - 0.40) / 0.38)
        else:
            return mix(deep, dark, (t - 0.78) / 0.22)

    rows = []
    for y in range(h):
        row = bytearray()
        for x in range(w):
            dx, dy = x - cx, y - cy
            dist = math.sqrt(dx * dx + dy * dy)
            if dist > R:
                # 圆外：柔和光晕
                glow = max(0.0, 1.0 - (dist - R) / (size * 0.10))
                c = tuple(int(bg[i] + gold[i] * 0.16 * glow) for i in range(3))
            else:
                # 光照方向：左上亮
                t = 0.5 - (dx + dy) / (R * 2.6)
                base = metal(t)
                if dist > R * 0.93:
                    c = dark                      # 外齿边
                elif dist > R * 0.86:
                    c = mix(dark, light, 0.35 + 0.3 * math.cos(math.atan2(dy, dx) * 24))
                elif dist > R * 0.82:
                    c = light                     # 内高光圈
                elif dist > R * 0.78:
                    c = mix(deep, light, 0.4)
                else:
                    c = base
                    # 中心刻一个 "¥" 字形（用线条判定）
                    u, v = dx / R, dy / R
                    stroke = size * 0.035
                    hit = False
                    # 两条竖线
                    if abs(u + 0.12) < 0.045 and -0.5 < v < 0.5: hit = True
                    if abs(u - 0.12) < 0.045 and -0.5 < v < 0.5: hit = True
                    # 两条斜线（Y 上半）
                    if -0.5 < v < 0.0:
                        if abs(u - (v + 0.5) * 0.62) < 0.045: hit = True
                        if abs(u + (v + 0.5) * 0.62) < 0.045: hit = True
                    # 两条横线
                    if abs(v - 0.06) < 0.04 and abs(u) < 0.42: hit = True
                    if abs(v - 0.28) < 0.04 and abs(u) < 0.42: hit = True
                    if hit:
                        shade = 0.55 + 0.25 * (0.5 - (dx + dy) / (R * 2.6))
                        c = mix(ink, base, 0.10 + 0.12 * shade)
                    # 内圈线
                    if abs(dist - R * 0.70) < size * 0.008:
                        c = mix(base, ink, 0.35)
            row += bytes((c[0], c[1], c[2], 255))
        rows.append(bytes(row))

    raw = b''.join(b'\x00' + r for r in rows)

    def chunk(tag, data):
        return struct.pack('>I', len(data)) + tag + data + struct.pack('>I', zlib.crc32(tag + data) & 0xffffffff)

    png = (b'\x89PNG\r\n\x1a\n'
           + chunk(b'IHDR', struct.pack('>IIBBBBB', w, h, 8, 6, 0, 0, 0))
           + chunk(b'IDAT', zlib.compress(raw, 9))
           + chunk(b'IEND', b''))
    with open(path, 'wb') as f:
        f.write(png)
    print('written:', path, os.path.getsize(path), 'bytes')

if __name__ == '__main__':
    base = sys.argv[1] if len(sys.argv) > 1 else '.'
    make_png(192, os.path.join(base, 'icon-192.png'))
    make_png(512, os.path.join(base, 'icon-512.png'))
