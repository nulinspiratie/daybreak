import { spawn } from 'node:child_process'
import { DaybreakError } from '@daybreak/core'

/** Hand a link or path to the OS, keeping the destination out of command text. */
export function openLink(
  link: string,
  platform: NodeJS.Platform = process.platform,
  spawnFn: typeof spawn = spawn,
): void {
  if (typeof link !== 'string' || link.trim() === '')
    throw new DaybreakError('invalid', 'This task has no link')
  if (link.includes('\0')) throw new DaybreakError('invalid', 'Link contains a NUL byte')
  // xdg-open and open would read a leading dash as an option.
  if (link.startsWith('-')) throw new DaybreakError('invalid', 'Link must not start with "-"')
  const windowsUrl = platform === 'win32' && /^(https?:|mailto:)/i.test(link)
  const cmd = windowsUrl
    ? 'powershell.exe'
    : platform === 'win32'
      ? 'explorer.exe'
      : platform === 'darwin'
        ? 'open'
        : 'xdg-open'
  const args = windowsUrl
    ? [
        '-NoProfile',
        '-NonInteractive',
        '-Command',
        'Start-Process -FilePath $env:DAYBREAK_OPEN_LINK -ErrorAction Stop',
      ]
    : [link]
  try {
    const child = spawnFn(cmd, args, {
      detached: true,
      stdio: 'ignore',
      shell: false,
      // An environment value is data even when the URL contains PowerShell syntax.
      ...(windowsUrl && { windowsHide: true, env: { ...process.env, DAYBREAK_OPEN_LINK: link } }),
    })
    // A missing opener (no xdg-open) must not crash the server.
    child.on('error', (e) => console.error(`openLink: could not launch ${cmd}: ${e.message}`))
    if (windowsUrl)
      child.on('exit', (code) => {
        if (code !== 0) console.error(`openLink: ${cmd} exited with code ${code}`)
      })
    child.unref()
  } catch (e) {
    throw new DaybreakError('invalid', `Could not open link: ${(e as Error).message}`)
  }
}
