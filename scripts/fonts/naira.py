"""Draws src/assets/fonts/manrope-naira.woff2 (UX audit M-03): Manrope has no naira sign, so this makes one from its
own N in every weight (200 to 800), with two bars as heavy as the weight asks for and a little space before the digit.
Only needed to redraw the sign: pip install fonttools brotli && python scripts/fonts/naira.py
"""
from array import array
from fontTools.subset import Options, Subsetter
from fontTools.ttLib import TTFont
from fontTools.ttLib.tables._g_l_y_f import GlyphCoordinates
from fontTools.varLib.iup import iup_delta

SOURCE = 'node_modules/@fontsource-variable/manrope/files/manrope-latin-wght-normal.woff2'
TARGET = 'src/assets/fonts/manrope-naira.woff2'
OVERHANG = 90   # how far the bars stick out past the letter
SPACE = 100     # clear space on each side of the bars
GAP = 150       # between the two bars
BAR = {'thin': 78, 'bold': 168}   # the bars' thickness at 200 and at 800, a little lighter than the stems

font = TTFont(SOURCE)
options = Options()
options.layout_features, options.name_IDs, options.notdef_outline = [], ['*'], True
subset = Subsetter(options)
subset.populate(unicodes=[ord('N')])
subset.subset(font)

glyph, variations = font['glyf']['N'], font['gvar'].variations['N']
assert len(variations) == 1, 'the N is expected to change in a straight line from thin to bold'
points = list(glyph.coordinates)
outline = len(points)
# The font leaves out movements that follow from their neighbours; the last four belong to the glyph's box.
deltas = iup_delta(variations[0].coordinates, [*points, (0, 0), (font['hmtx']['N'][0], 0), (0, 0), (0, 0)], glyph.endPtsOfContours)
bold = [(x + dx, y + dy) for (x, y), (dx, dy) in zip(points, deltas)]
height = max(y for _, y in points)


def bars(letter, thick):
    left, right = min(x for x, _ in letter) - OVERHANG, max(x for x, _ in letter) + OVERHANG
    middle = height / 2
    for bottom in (middle - GAP / 2 - thick, middle + GAP / 2):
        yield from ((left, bottom), (left, bottom + thick), (right, bottom + thick), (right, bottom))


def drawn(letter, thick):
    """The whole sign, moved so that the bars start SPACE from the edge, and its width."""
    every = [*letter, *bars(letter, thick)]
    left = min(x for x, _ in every)
    every = [(round(x - left + SPACE), round(y)) for x, y in every]
    return every, max(x for x, _ in every) + SPACE


thin_points, thin_width = drawn(points, BAR['thin'])
bold_points, bold_width = drawn(bold[:outline], BAR['bold'])
glyph.coordinates = GlyphCoordinates(thin_points)
glyph.flags = array('B', [*glyph.flags, *[1] * 8])
glyph.flags[0] |= 0x40   # the bars cross the letter
glyph.endPtsOfContours += [outline + 3, outline + 7]
glyph.numberOfContours = 3
glyph.recalcBounds(font['glyf'])
variations[0].coordinates = [
    *[(bx - x, by - y) for (x, y), (bx, by) in zip(thin_points, bold_points)],
    (0, 0), (bold_width - thin_width, 0), (0, 0), (0, 0),
]
font['hmtx']['N'] = (thin_width, SPACE)
del font['HVAR']   # the widths then come from the outline's own variation
for table in font['cmap'].tables:
    table.cmap = {0x20A6: 'N'}
for name in font['name'].names:
    if name.nameID in (1, 4, 16):
        name.string = 'Manrope Naira'
font.flavor = 'woff2'
font.save(TARGET)
