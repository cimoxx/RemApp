# Vygeneruje logo appky Zoznamy: reverzný neón – svietiace azúrové pozadie, tmavý zoznam
# (dva odškrtnuté riadky a jeden čakajúci).
#   python3 tools/make_logo.py icons      (vyžaduje Pillow)
# Prepíše icon-192/512, icon-maskable-512 a apple-touch-icon. Ikonu do stavového riadku
# a skratky kreslí tools/make_icons.py.
import sys
from PIL import Image, ImageDraw, ImageFilter
S=4; W=512*S
def stroke(d, pts, w, fill):
    d.line(pts, fill=fill, width=w, joint='curve'); r=w/2
    for x,y in (pts[0],pts[-1]): d.ellipse([x-r,y-r,x+r,y+r],fill=fill)
def draw(size, light, dark, ink, maskable=False, rounded=True):
    # žiarivé pozadie: radiálne svetlejší stred, tmavšie okraje
    bg=Image.new('RGBA',(W,W),dark+(255,))
    spot=Image.new('RGBA',(W,W),(0,0,0,0)); ImageDraw.Draw(spot).ellipse([W*0.05,W*0.0,W*0.95,W*0.9],fill=light+(255,))
    bg=Image.alpha_composite(bg,spot.filter(ImageFilter.GaussianBlur(70*S)))
    k=0.70 if maskable else 1.0; off=256*(1-k)
    P=lambda x,y:((off+x*k)*S,(off+y*k)*S); w=int(30*k*S)
    def shape(width,fill):
        L=Image.new('RGBA',(W,W),(0,0,0,0)); d=ImageDraw.Draw(L)
        for i,y in enumerate((165,256,347)):
            if i<2: stroke(d,[P(128,y),P(150,y+20),P(186,y-20)],int(width*0.8),fill)
            else:
                cx,cy=P(157,y); r=width*0.55; d.ellipse([cx-r,cy-r,cx+r,cy+r],fill=fill)
            stroke(d,[P(232,y),P(350 if i==1 else 392,y)],int(width),fill)
        return L
    img=bg
    # jemný vnútorný tieň pod čiarami (vyryté do svetla) + tmavé čiary
    img=Image.alpha_composite(img,shape(int(w*1.25),ink+(70,)).filter(ImageFilter.GaussianBlur(8*S*k)))
    img=Image.alpha_composite(img,shape(w,ink+(255,)))
    m=Image.new('L',(W,W),0); md=ImageDraw.Draw(m)
    if maskable or not rounded: md.rectangle([0,0,W,W],fill=255)
    else: md.rounded_rectangle([0,0,W-1,W-1],radius=112*S,fill=255)
    res=Image.new('RGBA',(W,W),(0,0,0,0)); res.paste(img,(0,0),m)
    return res.resize((size,size),Image.LANCZOS)

LIGHT, DARK, INK = (130, 240, 255), (20, 170, 220), (3, 30, 45)   # azúrová

out = sys.argv[1]
draw(192, LIGHT, DARK, INK).save(f'{out}/icon-192.png')
draw(512, LIGHT, DARK, INK).save(f'{out}/icon-512.png')
draw(512, LIGHT, DARK, INK, maskable=True).save(f'{out}/icon-maskable-512.png')
draw(180, LIGHT, DARK, INK, rounded=False).convert('RGB').save(f'{out}/apple-touch-icon.png')
print('ok')
