"""The 2K surfaces for High and Ultra quality: colour and bump (normal) maps from Poly Haven, all CC0.

Downloads each set at 2K, then writes
  web/public/tex/hd/<name>.webp     2048 px colour
  web/public/tex/hd/<name>_n.webp   1024 px bump map (OpenGL normals)
  web/src/realm/texAvgHd.json       each colour map's mean in linear RGB (the shaders divide by it, so a texture only
                                    adds detail and the painted colours stay)

Run:  python3 tools/prep_tex_hd.py [cache_dir]
The 2K originals (about 38 MB) are kept in cache_dir (default: a temp folder), not in the repo.
"""
import json
import sys
import tempfile
import urllib.request
from pathlib import Path
from PIL import Image

ROOT = Path(__file__).resolve().parent.parent
OUT = ROOT / 'web/public/tex/hd'
# Our name -> the Poly Haven asset (https://polyhaven.com/a/<asset>).
PICKS = {
    'grass': 'sparse_grass',
    'dirt': 'dirt_floor',
    'rock': 'rock_face_03',
    'stone': 'rock_boulder_dry',
    'wood': 'rough_wood',
}
UA = {'User-Agent': 'texture-fetch/1.0'}


def get(url, dst):
    if dst.exists():
        return
    with urllib.request.urlopen(urllib.request.Request(url, headers=UA), timeout=180) as r:
        dst.write_bytes(r.read())


def lin(c):
    c /= 255.0
    return c / 12.92 if c <= 0.04045 else ((c + 0.055) / 1.055) ** 2.4


cache = Path(sys.argv[1]) if len(sys.argv) > 1 else Path(tempfile.gettempdir()) / 'crown-tex-hd'
cache.mkdir(parents=True, exist_ok=True)
OUT.mkdir(parents=True, exist_ok=True)
avg = {}
for name, asset in PICKS.items():
    d, n = cache / f'{name}_d.jpg', cache / f'{name}_n.jpg'
    if not (d.exists() and n.exists()):
        with urllib.request.urlopen(urllib.request.Request(f'https://api.polyhaven.com/files/{asset}', headers=UA), timeout=60) as r:
            files = json.load(r)
        get(files['Diffuse']['2k']['jpg']['url'], d)
        get(files['nor_gl']['2k']['jpg']['url'], n)
    col = Image.open(d).convert('RGB')
    col.save(OUT / f'{name}.webp', quality=80, method=6)
    Image.open(n).convert('RGB').resize((1024, 1024), Image.LANCZOS).save(OUT / f'{name}_n.webp', quality=88, method=6)
    small = list(col.resize((64, 64), Image.BOX).getdata())
    avg[name] = [round(sum(lin(float(px[k])) for px in small) / len(small), 4) for k in range(3)]
    print(name, asset, avg[name], (OUT / f'{name}.webp').stat().st_size, (OUT / f'{name}_n.webp').stat().st_size)
(ROOT / 'web/src/realm/texAvgHd.json').write_text(json.dumps(avg, indent=1) + '\n')
