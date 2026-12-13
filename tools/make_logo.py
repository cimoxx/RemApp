# Vygeneruje logo appky Zoznamy (neónové „Z“ s bodkou na tmavom pozadí):
#   python3 tools/make_logo.py icons      (vyžaduje Pillow)
# Prepíše icon-192/512, icon-maskable-512 a apple-touch-icon. Ikonu do stavového riadku
# a skratky kreslí tools/make_icons.py.
import sys
from PIL import Image, ImageDraw, ImageFilter

out = sys.argv[1]
S = 4                      # prekreslenie vo väčšom kvôli hladkým hranám
NEON = (56, 255, 156)
TOP, BOT = (8, 30, 24), (3, 16, 13)


def stroke(d, pts, w, fill):
    d.line(pts, fill=fill, width=w, joint='curve')
    r = w / 2
    for x, y in (pts[0], pts[-1]):
        d.ellipse([x - r, y - r, x + r, y + r], fill=fill)


def draw(size, maskable=False, rounded=True):
    W = 512 * S
    # pozadie: tmavý zelenočierny prechod + jemná mriežka
    bg = Image.new('RGBA', (W, W))
    gd = ImageDraw.Draw(bg)
    for y in range(W):
        t = y / W
        gd.line([(0, y), (W, y)], fill=tuple(int(TOP[i] + (BOT[i] - TOP[i]) * t) for i in range(3)) + (255,))
    grid = Image.new('RGBA', (W, W), (0, 0, 0, 0))
    gg = ImageDraw.Draw(grid)
    for v in range(0, W, 32 * S):
        gg.line([(v, 0), (v, W)], fill=NEON + (7,), width=S)
        gg.line([(0, v), (W, v)], fill=NEON + (7,), width=S)
    bg = Image.alpha_composite(bg, grid)

    k = 0.70 if maskable else 1.0          # maskable: piktogram v bezpečnej zóne
    off = 256 * (1 - k)
    P = lambda x, y: ((off + x * k) * S, (off + y * k) * S)
    z = [P(168, 140), P(344, 140), P(168, 372), P(350, 372)]
    dot = P(392, 128)
    w = int(34 * k * S)
    rd = 15 * k * S

    def shape(width, fill, dot_r):
        layer = Image.new('RGBA', (W, W), (0, 0, 0, 0))
        d = ImageDraw.Draw(layer)
        stroke(d, z, width, fill)
        d.ellipse([dot[0] - dot_r, dot[1] - dot_r, dot[0] + dot_r, dot[1] + dot_r], fill=fill)
        return layer

    img = bg
    # žiara: široká rozmazaná vrstva + užšia, potom ostrá čiara a svetlejší stred
    for width, alpha, blur in ((w * 2.4, 110, 28), (w * 1.4, 160, 10)):
        glow = shape(int(width), NEON + (alpha,), rd * 1.6).filter(ImageFilter.GaussianBlur(blur * S * k))
        img = Image.alpha_composite(img, glow)
    img = Image.alpha_composite(img, shape(w, NEON + (255,), rd))
    core = tuple(min(255, c + 70) for c in NEON)
    img = Image.alpha_composite(img, shape(int(w * 0.5), core + (95,), rd * 0.5).filter(ImageFilter.GaussianBlur(6 * S * k)))

    mask = Image.new('L', (W, W), 0)
    md = ImageDraw.Draw(mask)
    if maskable or not rounded:
        md.rectangle([0, 0, W, W], fill=255)
    else:
        md.rounded_rectangle([0, 0, W - 1, W - 1], radius=112 * S, fill=255)
    res = Image.new('RGBA', (W, W), (0, 0, 0, 0))
    res.paste(img, (0, 0), mask)
    return res.resize((size, size), Image.LANCZOS)


draw(192).save(f'{out}/icon-192.png')
draw(512).save(f'{out}/icon-512.png')
draw(512, maskable=True).save(f'{out}/icon-maskable-512.png')
draw(180, rounded=False).convert('RGB').save(f'{out}/apple-touch-icon.png')
print('ok')
