import { describe, expect, it } from 'vitest'
import { isMpvEvent, parseMpvChunk } from './mpvIpc'

describe('parseMpvChunk', () => {
  it('parses multiple newline-delimited messages in a single chunk', () => {
    const chunk =
      '{"event":"file-loaded"}\n' +
      '{"event":"property-change","id":1,"name":"time-pos","data":12.5}\n' +
      '{"request_id":4,"error":"success","data":true}\n'

    const res = parseMpvChunk('', chunk)
    expect(res.remainder).toBe('')
    expect(res.malformedLines).toEqual([])
    expect(res.messages).toHaveLength(3)
    expect(isMpvEvent(res.messages[0])).toBe(true)
    expect(res.messages[1]).toEqual({
      event: 'property-change',
      id: 1,
      name: 'time-pos',
      data: 12.5
    })
    expect(res.messages[2]).toEqual({ request_id: 4, error: 'success', data: true })
  })

  it('preserves partial trailing lines across chunks', () => {
    const first = parseMpvChunk('', '{"event":"property-change","id":2,')
    expect(first.messages).toEqual([])
    expect(first.remainder).toBe('{"event":"property-change","id":2,')

    const second = parseMpvChunk(
      first.remainder,
      '"name":"duration","data":3600}\r\n{"event":"playback-'
    )
    expect(second.messages).toEqual([
      { event: 'property-change', id: 2, name: 'duration', data: 3600 }
    ])
    expect(second.remainder).toBe('{"event":"playback-')

    const third = parseMpvChunk(second.remainder, 'restart"}\n')
    expect(third.messages).toEqual([{ event: 'playback-restart' }])
    expect(third.remainder).toBe('')
  })

  it('ignores blank lines and isolates malformed JSON without losing valid messages', () => {
    const chunk = '\nnot-json\n{"event":"end-file","reason":"eof"}\n[]\n'
    const res = parseMpvChunk('', chunk)
    expect(res.messages).toEqual([{ event: 'end-file', reason: 'eof' }])
    expect(res.malformedLines).toEqual(['not-json', '[]'])
  })
})
