# Takes the outlines of the icons named in icons.txt from the Material Symbols font: python3 design/iphone/icons.py
import json, pathlib
from fontTools.ttLib import TTFont
from fontTools.varLib.instancer import instantiateVariableFont
from fontTools.pens.svgPathPen import SVGPathPen
here = pathlib.Path(__file__).parent
font = here.parent.parent / 'node_modules/material-symbols/material-symbols-rounded.woff2'
out = {}
for fill in (0, 1):
    f = instantiateVariableFont(TTFont(font), {'FILL': fill, 'wght': 500, 'GRAD': 0, 'opsz': 24})
    glyphs, names = f.getGlyphSet(), set(f.getGlyphOrder())
    for n in (here / 'icons.txt').read_text().split():
        if n not in names: raise SystemExit(f'no icon named {n}')
        pen = SVGPathPen(glyphs, ntos=lambda v: f'{v:g}' if v == int(v) else f'{v:.0f}')
        glyphs[n].draw(pen); out.setdefault(n, []).append(pen.getCommands())
    out['size'] = f['head'].unitsPerEm
(here / 'icons.json').write_text(json.dumps(out, separators=(',', ':')))
print(len(out) - 1, 'icons')
