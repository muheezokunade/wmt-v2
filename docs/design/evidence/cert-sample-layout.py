import glob, subprocess, sys
import numpy as np
from PIL import Image, ImageDraw, ImageFont

BG = '/home/claude/cert/bg.png'
CG = glob.glob('/tmp/fontsource-cormorant-garamond-*/package/files/')[0]
GV = glob.glob('/tmp/fontsource-great-vibes-*/package/files/')[0]
SERIF7 = CG + 'cormorant-garamond-latin-700-normal.woff'
SERIF6 = CG + 'cormorant-garamond-latin-600-normal.woff'
ITAL = CG + 'cormorant-garamond-latin-500-italic.woff'
SCRIPT = GV + 'great-vibes-latin-400-normal.woff'
INK = (28, 33, 46); EMERALD = (14, 84, 56); GOLD = (150, 112, 40); SOFT = (88, 84, 76)
RIBBON = {'yellow': (205, 150, 28), 'green': (20, 110, 70), 'blue': (34, 74, 160), 'brown': (110, 66, 36), 'black': None}

def font(p, s): return ImageFont.truetype(p, s)

def center(d, y, text, f, fill, cx=745, track=0):
    if track:
        w = sum(f.getlength(c) for c in text) + track * (len(text) - 1); x = cx - w / 2
        for c in text: d.text((x, y), c, font=f, fill=fill); x += f.getlength(c) + track
    else:
        d.text((cx - f.getlength(text) / 2, y), text, font=f, fill=fill)

def recolour_ribbon(im, colour):
    if colour is None: return im
    a = np.asarray(im).astype(np.float32)
    x0, x1, y0, y1 = 640, 840, 850, 1010
    region = a[y0:y1, x0:x1]
    lum = region.mean(axis=2)
    r, g, b = region[..., 0], region[..., 1], region[..., 2]
    ys = np.arange(y0, y1)[:, None]
    xs = np.arange(x0, x1)[None, :]
    inside = (xs > 655) & (xs < 830) & (ys > 872) & ~((ys > 893) & (ys < 912) & ((xs < 668) | (xs > 820)))
    mask = ((lum < 70) & ((g - r) < 12) & inside)[..., None]
    shade = (lum / 70.0)[..., None]                  # keep satin highlights
    tint = np.array(colour, np.float32)[None, None, :]
    new = np.clip(tint * (0.45 + 0.75 * shade), 0, 255)
    region[:] = np.where(mask, new, region)
    return Image.fromarray(a.astype(np.uint8))

def logo(size):
    png = '/tmp/wmt-logo.png'
    subprocess.run(['rsvg-convert', '-h', str(size), '/tmp/m/public/brand/wmt-coloured.svg', '-o', png], check=True)
    im = Image.open(png).convert('RGBA'); a = np.asarray(im).copy()
    white = (a[..., 0] > 200) & (a[..., 1] > 200) & (a[..., 2] > 200) & (a[..., 3] > 0)
    a[white, :3] = INK
    return Image.fromarray(a)

def make(belt, name, date, code, out):
    im = recolour_ribbon(Image.open(BG).convert('RGB'), RIBBON[belt]).convert('RGBA')
    try:
        lg = logo(70); im.alpha_composite(lg, (745 - lg.width // 2, 128))
    except Exception as e:
        print('logo skipped', e)
    d = ImageDraw.Draw(im)
    center(d, 218, 'CERTIFICATE OF ACHIEVEMENT', font(SERIF6, 26), EMERALD, track=6)
    center(d, 258, f'{belt.title()} Belt', font(SERIF7, 84), INK)
    center(d, 372, 'This is to certify that', font(ITAL, 32), SOFT)
    center(d, 405, name, font(SCRIPT, 112), INK)
    d.line((520, 535, 970, 535), fill=GOLD, width=2)
    center(d, 552, f'has reached the {belt.title()} Belt in We Move Tomorrow,', font(ITAL, 31), SOFT)
    center(d, 590, 'showing up day after day with discipline and intention.', font(ITAL, 31), SOFT)
    # date (left of seal) and code (right of seal)
    fv = font(SERIF6, 30); fl = font(SERIF6, 20)
    for cx, val, lab in ((410, date, 'DATE'), (1080, code, 'VERIFICATION CODE')):
        center(d, 742, val, fv, INK, cx=cx)
        d.line((cx - 150, 785, cx + 150, 785), fill=GOLD, width=1)
        center(d, 795, lab, fl, SOFT, cx=cx, track=2)
    center(d, 828, 'app.wemovetomorrow.com/verify', font(ITAL, 20), SOFT, cx=1080)
    im.convert('RGB').save(out, quality=95)
    print('wrote', out)

if __name__ == '__main__':
    make('yellow', 'Muheez', '30 June 2026', 'WMT-HLWB-4B', '/home/claude/cert/WMT certificate sample - Yellow belt.png')
    make('black', 'Muheez', '30 June 2026', 'WMT-HLWB-4B', '/home/claude/cert/black.png')
