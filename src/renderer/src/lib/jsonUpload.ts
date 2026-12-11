export async function readJsonUpload(file: File): Promise<unknown> {
  if (file.size > 2 * 1024 * 1024) throw new Error('Il file supera il limite di 2 MB.')
  try { return JSON.parse(await file.text()) as unknown }
  catch { throw new Error('Il file non contiene JSON valido.') }
}
