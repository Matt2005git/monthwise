# Draws the Monthwise icons: navy tile, calendar grid of dots, one blue (today) and one amber (overdue).
# Run from the repo root: python3 tools/make_icons.py
from PIL import Image, ImageDraw

def draw(size, maskable=False):
    S = size * 4
    im = Image.new('RGBA', (S, S), (0, 0, 0, 0))
    d = ImageDraw.Draw(im)
    if maskable:
        d.rectangle([0, 0, S, S], fill=(15, 27, 45, 255))
        inner, pad = S * 0.62, S * 0.19   # keep the glyph inside the 80% safe zone
    else:
        d.rounded_rectangle([0, 0, S - 1, S - 1], radius=int(S * 0.22), fill=(15, 27, 45, 255))
        inner, pad = S, 0
    ox = pad + inner * 0.2; oy = pad + inner * 0.24; w = inner * 0.6
    d.rounded_rectangle([ox, oy - inner * 0.06, ox + w, oy + inner * 0.02], radius=int(inner * 0.03), fill=(76, 155, 255, 255))
    step = w / 3; rad = inner * 0.045
    for r in range(3):
        for c in range(4):
            x = ox + c * step; y = oy + inner * 0.16 + r * step * 0.95
            col = (232, 238, 247, 235)
            if (r, c) == (1, 2): col = (76, 155, 255, 255)
            if (r, c) == (0, 0): col = (244, 169, 60, 255)
            d.ellipse([x - rad, y - rad, x + rad, y + rad], fill=col)
    return im.resize((size, size), Image.LANCZOS)

draw(192).save('icon-192.png')
draw(512).save('icon-512.png')
draw(512, maskable=True).save('icon-maskable-512.png')
draw(180, maskable=True).convert('RGB').save('apple-touch-icon.png')
draw(48).save('favicon.png')
