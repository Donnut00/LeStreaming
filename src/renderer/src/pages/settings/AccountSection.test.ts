import { afterEach, describe, expect, it, vi } from 'vitest'
import { loadAvatarPreview } from './AccountSection'

describe('loadAvatarPreview', () => {
  const orig = globalThis.createImageBitmap
  afterEach(() => {
    globalThis.createImageBitmap = orig
  })

  it('calls onInvalid when createImageBitmap rejects', async () => {
    globalThis.createImageBitmap = vi.fn().mockRejectedValue(new Error('corrupt image'))
    const onInvalid = vi.fn()
    const canvas = { getContext: vi.fn() } as unknown as HTMLCanvasElement
    await loadAvatarPreview(new File(['bad'], 'bad.png', { type: 'image/png' }), canvas, () => false, onInvalid)
    expect(onInvalid).toHaveBeenCalledTimes(1)
  })

  it('ignores rejection after unmount', async () => {
    globalThis.createImageBitmap = vi.fn().mockRejectedValue(new Error('corrupt image'))
    const onInvalid = vi.fn()
    const canvas = { getContext: vi.fn() } as unknown as HTMLCanvasElement
    await loadAvatarPreview(new File(['bad'], 'bad.png', { type: 'image/png' }), canvas, () => true, onInvalid)
    expect(onInvalid).not.toHaveBeenCalled()
  })

  it('draws centered square and closes the bitmap', async () => {
    const drawImage = vi.fn()
    const close = vi.fn()
    globalThis.createImageBitmap = vi.fn().mockResolvedValue({ width: 400, height: 200, close })
    const onInvalid = vi.fn()
    const canvas = { getContext: vi.fn().mockReturnValue({ drawImage }) } as unknown as HTMLCanvasElement
    await loadAvatarPreview(new File(['ok'], 'ok.png', { type: 'image/png' }), canvas, () => false, onInvalid)
    expect(drawImage).toHaveBeenCalledWith(expect.anything(), 100, 0, 200, 200, 0, 0, 256, 256)
    expect(close).toHaveBeenCalledTimes(1)
    expect(onInvalid).not.toHaveBeenCalled()
  })
})
