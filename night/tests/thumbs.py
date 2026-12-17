from PIL import Image, ImageChops
import os
HERE = os.path.dirname(os.path.abspath(__file__))
U = os.path.join(HERE, 'tpl') + '/'  # page renders: tpl/<id>.png (pdftoppm -r 110 -png -singlefile)
O = os.path.join(HERE, '..', '..', 'templates') + '/'
# share of the page width to keep, and where the first ink sits (share of the thumbnail height)
P = {'article': (.74, .09), 'thesis': (.62, .33), 'ieee': (.8, .06), 'cv': (.78, .07), 'letter': (.8, .12), 'poster': (.8, .03), 'lab': (.74, .09), 'homework': (.74, .09)}
for t, (k, y) in P.items():
    i = Image.open(U + t + '.png').convert('RGB')
    W, H = i.size
    diff = ImageChops.difference(i, Image.new('RGB', i.size, 'white')).convert('L')
    box = diff.point(lambda v: 255 if v > 60 else 0).getbbox()
    w = int(W * k) if t == 'thesis' else int((box[2] - box[0]) * 1.14)
    h = int(w * 1.4)
    cx = (box[0] + box[2]) // 2 
    x = cx - w // 2
    top = int(box[1] - h * y)
    s = Image.new('RGB', (w, h), 'white')
    s.paste(i, (-x, -top))
    s.resize((400, 560), Image.LANCZOS).save(O + t + '.webp', quality=82, method=6)
