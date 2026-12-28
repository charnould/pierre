import type { BrowserWindow, IpcMainInvokeEvent } from 'electron'

/**
 * Verifies that an IPC invoke event originated from the expected BrowserWindow's main frame.
 */
export function assertWindowMainFrameSender(
  event: IpcMainInvokeEvent,
  getWindow: () => BrowserWindow | null
): void {
  const expected = getWindow()
  if (!expected || expected.isDestroyed()) {
    throw new Error('IPC sender rejected: window unavailable')
  }
  if (
    event.sender !== expected.webContents ||
    event.senderFrame !== expected.webContents.mainFrame
  ) {
    throw new Error('IPC sender rejected: unauthorized frame')
  }
}
