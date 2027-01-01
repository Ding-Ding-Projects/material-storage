# Makes the fonts of the iPhone app from the same packages the pages use: Google Sans Flex and Material Symbols, both free
# to ship (SIL Open Font License and Apache 2.0). Only the symbols that the app names are taken. Run it after an icon was
# added somewhere; scripts/check-ios-icons.mjs says when that is needed.
#   python3 -m pip install fonttools brotli && python3 phone/ios/Look/fonts.py
import json, pathlib, re
from fontTools import subset
from fontTools.ttLib import TTFont
from fontTools.varLib import instancer

here = pathlib.Path(__file__).parent; root = here.parents[2]; out = here / 'Sources/Look/Resources'

def rename(f, family):
    for n in list(f['name'].names):
        if n.nameID in (1, 16): f['name'].setName(family, n.nameID, n.platformID, n.platEncID, n.langID)
        elif n.nameID == 4: f['name'].setName(family, 4, n.platformID, n.platEncID, n.langID)
        elif n.nameID in (6, 25): f['name'].setName(family.replace(' ', ''), n.nameID, n.platformID, n.platEncID, n.langID)

def words(part, family, name):
    f = TTFont(root / f'node_modules/@fontsource-variable/google-sans-flex/files/google-sans-flex-{part}-full-normal.woff2')
    f = instancer.instantiateVariableFont(f, {'ROND': 100, 'slnt': 0, 'wdth': (100, 100, 115), 'wght': (400, 400, 800), 'opsz': (12, 18, 40)})
    rename(f, family); f.flavor = None; f.save(out / name)

def symbols():
    f = TTFont(root / 'node_modules/material-symbols/material-symbols-rounded.woff2')
    by = {g: c for c, g in f.getBestCmap().items() if c >= 0xE000}
    # Some names are only another word for a symbol with a newer name, and the font knows them by their letters.
    letter = {g: chr(c) for c, g in f.getBestCmap().items() if 32 < c < 127}
    for look in f['GSUB'].table.LookupList.Lookup:
        for part in look.SubTable:
            for first, all_ in getattr(getattr(part, 'ExtSubTable', part), 'ligatures', {}).items():
                for l in all_:
                    name = ''.join(letter.get(g, '?') for g in [first, *l.Component])
                    if l.LigGlyph in by: by.setdefault(name, by[l.LigGlyph])
    used = set()
    for p in [*root.glob('ui/src/**/*.ts'), *here.glob('Sources/**/*.swift')]:
        used |= set(re.findall(r"""['"]([a-z][a-z0-9_]{1,40})['"]""", p.read_text('utf8')))
    names = sorted(n for n in used if n in by)
    o = subset.Options(); o.layout_features = []; o.notdef_outline = True
    s = subset.Subsetter(o); s.populate(unicodes=[by[n] for n in names]); s.subset(f)
    f = instancer.instantiateVariableFont(f, {'GRAD': 0, 'opsz': 24, 'wght': (400, 400, 700)})
    rename(f, 'Storage Symbols'); f.flavor = None; f.save(out / 'StorageSymbols.ttf')
    (out / 'symbols.json').write_text(json.dumps({n: by[n] for n in names}, separators=(',', ':')) + '\n')
    print(len(names), 'symbols')

out.mkdir(parents=True, exist_ok=True)
words('latin', 'Storage Sans', 'StorageSans.ttf'); words('latin-ext', 'Storage Sans More', 'StorageSansMore.ttf'); symbols()
