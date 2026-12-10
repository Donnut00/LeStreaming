const NAMES: Record<string, string> = {
  ita: 'Italiano', it: 'Italiano', italian: 'Italiano', italiano: 'Italiano',
  eng: 'Inglese', en: 'Inglese', english: 'Inglese',
  fra: 'Francese', fre: 'Francese', fr: 'Francese', french: 'Francese',
  deu: 'Tedesco', ger: 'Tedesco', de: 'Tedesco', german: 'Tedesco',
  spa: 'Spagnolo', es: 'Spagnolo', spanish: 'Spagnolo', latino: 'Spagnolo (America Latina)',
  por: 'Portoghese', pt: 'Portoghese', portuguese: 'Portoghese',
  rus: 'Russo', ru: 'Russo', russian: 'Russo',
  jpn: 'Giapponese', ja: 'Giapponese', japanese: 'Giapponese',
  kor: 'Coreano', ko: 'Coreano', korean: 'Coreano',
  zho: 'Cinese', chi: 'Cinese', zh: 'Cinese', chinese: 'Cinese',
  ara: 'Arabo', ar: 'Arabo', arabic: 'Arabo',
  hin: 'Hindi', hi: 'Hindi', hindi: 'Hindi',
  tur: 'Turco', tr: 'Turco', turkish: 'Turco',
  pol: 'Polacco', pl: 'Polacco', polish: 'Polacco',
  nld: 'Olandese', dut: 'Olandese', nl: 'Olandese', dutch: 'Olandese',
  swe: 'Svedese', sv: 'Svedese', swedish: 'Svedese',
  multi: 'Più lingue'
}

/** Language code / English name -> Italian name. Unknown codes are returned in upper case. */
export function languageName(code: string): string {
  const key = code.trim().toLowerCase()
  if (!key) return ''
  return NAMES[key] ?? code.trim().toUpperCase()
}

/** Distinct Italian names, order preserved. */
export function languageNames(codes: string[]): string[] {
  const out: string[] = []
  for (const c of codes) {
    const n = languageName(c)
    if (n && !out.includes(n)) out.push(n)
  }
  return out
}

/** Languages selectable in settings (ISO 639-2 codes as used by mpv). */
export const SELECTABLE_LANGUAGES: Array<{ code: string; name: string }> = [
  { code: 'ita', name: 'Italiano' },
  { code: 'eng', name: 'Inglese' },
  { code: 'fra', name: 'Francese' },
  { code: 'deu', name: 'Tedesco' },
  { code: 'spa', name: 'Spagnolo' },
  { code: 'por', name: 'Portoghese' },
  { code: 'jpn', name: 'Giapponese' },
  { code: 'kor', name: 'Coreano' }
]
