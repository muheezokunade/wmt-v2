const fontLoads = new Map<number, Promise<FontFace>>();

/** A Mushaf page's own glyph font (QPC v2), loaded once per page and shared by every reader view. */
export function qpcFont(page: number) {
  let loading = fontLoads.get(page);
  if (!loading) {
    loading = new FontFace('WmtQpc' + page,
      'url(https://verses.quran.foundation/fonts/quran/hafs/v2/woff2/p' + page + '.woff2)').load()
      .then((font) => { document.fonts.add(font); return font; })
      .catch((error: unknown) => { fontLoads.delete(page); throw error; });
    fontLoads.set(page, loading);
  }
  return loading;
}
