"""Bakes public/globe.webp, the height map of the hero globe, from Natural Earth 1:50m data (public domain).
Usage: python bake-globe.py <folder with ne_50m_land, ne_50m_lakes and ne_50m_admin_0_boundary_lines_land .geojson>"""
import json, sys
from pathlib import Path
from PIL import Image, ImageDraw, ImageFilter
src, W, H = Path(sys.argv[1]), 8192, 4096
img = Image.new('L', (W, H), 0)
d = ImageDraw.Draw(img)
px = lambda ring: [((p[0] + 180) / 360 * W, (90 - p[1]) / 180 * H) for p in ring]
def geoms(name):
    for f in json.loads((src / f'{name}.geojson').read_text('utf8'))['features']:
        g = f['geometry']
        if g: yield from (g['coordinates'] if g['type'].startswith('Multi') else [g['coordinates']])
for poly in geoms('ne_50m_land'):
    d.polygon(px(poly[0]), fill=255)
    for hole in poly[1:]: d.polygon(px(hole), fill=0)
for poly in geoms('ne_50m_lakes'): d.polygon(px(poly[0]), fill=0)
for line in geoms('ne_50m_admin_0_boundary_lines_land'): d.line(px(line), fill=120, width=7)
img = img.filter(ImageFilter.GaussianBlur(3)).resize((4096, 2048), Image.LANCZOS)
img.save(Path(__file__).parent.parent / 'public' / 'globe.webp', quality=82, method=6)
