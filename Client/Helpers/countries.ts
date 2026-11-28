/** Country names in English, from the browser's own region data (no list to keep up to date). */
export const countryNames = (): string[] => {
  try {
    const names = new Intl.DisplayNames(['en'], { type: 'region', fallback: 'none' });
    const out = new Set<string>();
    const A = 65;
    for (let i = 0; i < 26; i++) for (let j = 0; j < 26; j++) {
      const n = names.of(String.fromCharCode(A + i, A + j));
      if (n && n.length > 2) out.add(n);
    }
    return [...out].sort((a, b) => a.localeCompare(b));
  } catch { return []; }
};
