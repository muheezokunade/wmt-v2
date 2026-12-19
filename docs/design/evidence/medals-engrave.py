import glob
import numpy as np
from PIL import Image, ImageDraw, ImageFont, ImageFilter

CG = glob.glob('/tmp/fontsource-cormorant-garamond-*/package/files/')[0]
BOLD = CG + 'cormorant-garamond-latin-700-normal.woff'
MET = {'gold': ([255, 226, 140], [176, 124, 36]), 'silver': ([250, 250, 252], [150, 155, 165]), 'bronze': ([240, 190, 140], [140, 84, 44])}

def engrave(im, text, f, cy, metal, track=0):
    W, H = im.size
    m = Image.new('L', im.size, 0); d = ImageDraw.Draw(m)
    w = sum(f.getlength(c) for c in text) + track * (len(text) - 1); x = (W - w) / 2
    for c in text:
        d.text((x, cy), c, font=f, fill=255, anchor='lm'); x += f.getlength(c) + track
    top, bot = map(np.array, MET[metal]); ys = np.linspace(0, 1, H)[:, None, None]
    fill = Image.fromarray(((top * (1 - ys) + bot * ys) * np.ones((H, W, 3))).astype(np.uint8))
    im = im.copy()
    im.paste(Image.new('RGB', im.size, (0, 40, 32)), (6, 8), m.filter(ImageFilter.GaussianBlur(6)).point(lambda v: int(v * 0.7)))
    im.paste(fill, (0, 0), m)
    im.paste(Image.new('RGB', im.size, (255, 250, 230)), (-1, -1), m.filter(ImageFilter.FIND_EDGES).point(lambda v: int(v * 0.35)))
    return im

def streak(src, n, metal, out):
    im = Image.open(src).convert('RGB')
    im = engrave(im, n, ImageFont.truetype(BOLD, 300 if len(n) < 3 else 280), 600, metal)
    im = engrave(im, 'DAYS', ImageFont.truetype(BOLD, 70), 800, metal, track=14)
    im.save(out)

streak('streak-bronze-blank.png', '30', 'bronze', 'streak-30.png')
streak('streak-silver-blank.png', '100', 'silver', 'streak-100.png')
streak('streak-gold-blank.png', '365', 'gold', 'streak-365.png')

def locked(p):
    a = Image.open(p).convert('L').convert('RGB')
    return Image.blend(Image.new('RGB', a.size, (240, 236, 230)), a, 0.45)

items = [('belt-yellow.png', 'Yellow belt'), (None, 'Green belt (to make)'), ('belt-blue.png', 'Blue belt'), ('belt-brown.png', 'Brown belt'), ('belt-black.png', 'Black belt'),
         ('streak-30.png', '30 days in a row'), ('streak-100.png', '100 days in a row'), ('streak-365.png', '365 days in a row'), ('season.png', 'Season'), ('streak-100.png', 'Locked (example)')]
S = 220; cols = 5
sheet = Image.new('RGB', (cols * (S + 20) + 20, 2 * (S + 60) + 30), (244, 239, 231)); d = ImageDraw.Draw(sheet)
lab = ImageFont.truetype(glob.glob('/tmp/fonts/fontsource-manrope-*/files/manrope-latin-600-normal.woff')[0], 19)
for i, (p, t) in enumerate(items):
    r, c = divmod(i, cols); x = 20 + c * (S + 20); y = 20 + r * (S + 60)
    if p is None:
        d.ellipse((x + 20, y + 20, x + S - 20, y + S - 20), outline=(180, 170, 160), width=3)
    else:
        img = locked(p) if t.startswith('Locked') else Image.open(p).convert('RGB')
        sheet.paste(img.resize((S, S), Image.LANCZOS), (x, y))
    d.text((x + S / 2, y + S + 12), t, font=lab, fill=(40, 40, 50), anchor='ma')
sheet.save('WMT medals set.png')
print('ok')
