export function shouldSaveProgress(position: number, duration: number): boolean {
  return Number.isFinite(position) && position >= 0 && Number.isFinite(duration) && duration > 0
}

export function srtToVtt(text: string, delay = 0): string {
  const shifted = text.replace(/(\d{2,}):(\d{2}):(\d{2})[,.](\d{3})/g, (_, h: string, m: string, s: string, ms: string) => {
    const total = Math.max(0, Math.round((Number(h) * 3600 + Number(m) * 60 + Number(s) + Number(ms) / 1000 + delay) * 1000))
    const hours = Math.floor(total / 3600000)
    const minutes = Math.floor(total / 60000) % 60
    const seconds = Math.floor(total / 1000) % 60
    return `${String(hours).padStart(2, '0')}:${String(minutes).padStart(2, '0')}:${String(seconds).padStart(2, '0')}.${String(total % 1000).padStart(3, '0')}`
  })
  return `WEBVTT\n\n${shifted.replace(/^\uFEFF?WEBVTT[^\n]*\n*/i, '')}`
}
