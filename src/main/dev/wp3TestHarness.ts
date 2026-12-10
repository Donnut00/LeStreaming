import { execFile } from 'node:child_process'
import { join } from 'node:path'
import { app, screen, type BrowserWindow } from 'electron'
import type { PlayRequest } from '@shared/types'
import type { PlayerSessionManager } from '../player/session'
import { redactSensitive } from '../player/mpvProcess'

export interface Wp3TestHarnessDeps {
  session: PlayerSessionManager
  getMainWindow: () => BrowserWindow | null
}

/**
 * Dev-only smoke trigger (never active in packaged builds):
 *   LESTREAMING_TEST_STREAM=<url> [LESTREAMING_TEST_AUTOMATION=1]
 *   [LESTREAMING_TEST_SCENARIO=eof|quit]  eof: wait for natural end of file then close;
 *                                         quit: app.quit() while playing.
 */
export function registerWp3TestHarness(deps: Wp3TestHarnessDeps): void {
  const testStreamUrl = !app.isPackaged ? process.env['LESTREAMING_TEST_STREAM'] : undefined
  const mainWindow = deps.getMainWindow()
  if (!testStreamUrl || !mainWindow) return

  const session = deps.session
  const getMainWindow = deps.getMainWindow
  const req: PlayRequest = {
    metaId: 'tt0000000',
    type: 'movie',
    videoId: 'tt0000000',
    title: process.env['LESTREAMING_TEST_TITLE'] || 'Big Buck Bunny (Test WP3)',
    stream: {
      addonName: 'TestStream',
      url: testStreamUrl,
      title: 'Test Stream 1080p',
      resolution: '1080p',
      hdr: null,
      remux: false,
      languages: ['eng'],
      cached: true
    }
  }

  const sleep = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms))
  const waitFor = async (pred: () => boolean, ms = 15_000): Promise<boolean> => {
    const start = Date.now()
    while (Date.now() - start < ms) {
      if (pred()) return true
      await sleep(150)
    }
    return false
  }

  const runTestTrigger = async (): Promise<void> => {
    try {
      let captureDisplay = screen.getPrimaryDisplay()
      const mw = getMainWindow()
      if (process.env['LESTREAMING_TEST_NON_PRIMARY'] === '1' && mw && !mw.isDestroyed()) {
        const primaryId = screen.getPrimaryDisplay().id
        const alt = screen.getAllDisplays().find((d) => d.id !== primaryId && d.workArea.width >= 1024)
        if (alt) {
          captureDisplay = alt
          mw.setBounds({
            x: alt.workArea.x + 60,
            y: alt.workArea.y + 60,
            width: Math.min(1280, alt.workArea.width - 120),
            height: Math.min(720, alt.workArea.height - 120)
          })
        }
      }
      const captureDir = process.env['LESTREAMING_TEST_CAPTURE_DIR']
      const ffmpegBin = process.env['LESTREAMING_FFMPEG'] || 'ffmpeg'
      const snap = async (filename: string): Promise<void> => {
        if (!captureDir) return
        const b = captureDisplay.bounds
        const sf = captureDisplay.scaleFactor || 1
        const outPath = join(captureDir, filename)
        const ddaIdx = process.env['LESTREAMING_TEST_DDA_OUTPUT']
        const ffmpegArgs =
          ddaIdx !== undefined && ddaIdx !== ''
            ? [
                '-loglevel', 'error',
                '-filter_complex', `ddagrab=output_idx=${ddaIdx}:framerate=1,hwdownload,format=bgra`,
                '-frames:v', '1',
                '-update', '1',
                '-y',
                outPath
              ]
            : [
                '-loglevel', 'error',
                '-f', 'gdigrab',
                '-framerate', '1',
                '-offset_x', String(Math.round(b.x * sf)),
                '-offset_y', String(Math.round(b.y * sf)),
                '-video_size', `${Math.round(b.width * sf)}x${Math.round(b.height * sf)}`,
                '-i', 'desktop',
                '-frames:v', '1',
                '-update', '1',
                '-y',
                outPath
              ]
        await new Promise<void>((resolve) => {
          execFile(ffmpegBin, ffmpegArgs, (err) => {
            console.log('[WP3-TEST] Captured:', outPath, err ? `ERR: ${err.message}` : 'OK')
            resolve()
          })
        })
      }
      await sleep(800)
      console.log('[WP3-TEST] Opening player for:', redactSensitive(testStreamUrl))
      await session.open(req)
      if (process.env['LESTREAMING_TEST_AUTOMATION'] !== '1') return

      const scenario = process.env['LESTREAMING_TEST_SCENARIO'] || ''
      const loaded = await waitFor(
        () => session.getState().fileLoaded === true && session.getState().durationSec > 0
      )
      console.log('[WP3-TEST] Loaded:', loaded, 'state:', JSON.stringify(session.getState()))

      if (scenario === 'eof') {
        const ended = await waitFor(() => session.getState().status === 'ended', 40_000)
        console.log(
          '[WP3-TEST] EOF reached:',
          ended,
          JSON.stringify({
            status: session.getState().status,
            positionSec: session.getState().positionSec,
            durationSec: session.getState().durationSec
          })
        )
        await sleep(1500) // a second 'player:ended' would show up in the log by now
      } else if (scenario === 'quit') {
        await sleep(1500)
        console.log('[WP3-TEST] Quitting app while playing, status:', session.getState().status)
        app.quit()
        return
      } else if (loaded) {
        await sleep(1200)
        await session.command({ type: 'seek', positionSec: 3 })
        await sleep(500)
        await session.command({ type: 'setVolume', volume: 75 })
        await session.command({ type: 'adjustSubDelay', deltaSec: 0.5 })
        await session.command({ type: 'setPause', paused: true })
        await sleep(600)
        console.log(
          '[WP3-TEST] After commands:',
          JSON.stringify({
            status: session.getState().status,
            paused: session.getState().paused,
            positionSec: session.getState().positionSec,
            durationSec: session.getState().durationSec,
            volume: session.getState().volume,
            subDelay: session.getState().subDelay
          })
        )

        await snap('wp3-playing.png')

        // Verify fullscreen toggle works cleanly with transparent BaseWindow + overlay
        await session.command({ type: 'toggleFullscreen' })
        await sleep(400)
        const winsFs = session.getWindows()
        console.log(
          '[WP3-TEST] Fullscreen on:',
          session.getState().fullscreen,
          'bounds:',
          winsFs
            ? JSON.stringify({
                playerContent: winsFs.playerWin.getContentBounds(),
                overlay: winsFs.overlayWin.getBounds()
              })
            : null
        )
        await session.command({ type: 'toggleFullscreen' })
        await sleep(400)
        console.log('[WP3-TEST] Fullscreen off:', session.getState().fullscreen)

        const wins = session.getWindows()
        if (wins && !wins.playerWin.isDestroyed() && !wins.overlayWin.isDestroyed()) {
          await session.command({ type: 'moveWindowBy', dx: 80, dy: 50 })
          await session.command({ type: 'resizeWindowBy', dw: -180, dh: -120 })
          await sleep(500)
          console.log(
            '[WP3-TEST] Bounds after move/resize:',
            JSON.stringify({
              playerContent: wins.playerWin.getContentBounds(),
              overlay: wins.overlayWin.getBounds()
            })
          )
          await snap('wp3-moved.png')
        }

        const holdMs = Number(process.env['LESTREAMING_TEST_HOLD_MS'] || '0')
        if (holdMs > 0) await sleep(holdMs)

        await session.command({ type: 'setPause', paused: false })
        await sleep(400)
      }
      await session.close()
      await sleep(600)
      console.log('[WP3-TEST] Closed. mainVisible:', getMainWindow()?.isVisible() ?? false)
      await snap('wp3-main.png')
    } catch (err) {
      console.error('[WP3-TEST] Error:', err instanceof Error ? redactSensitive(err.message) : 'unknown')
      await session.close()
    } finally {
      if (process.env['LESTREAMING_TEST_QUIT'] === '1') {
        app.quit()
      }
    }
  }

  mainWindow.once('ready-to-show', () => {
    void runTestTrigger()
  })
}
