import { describe, expect, it, mock } from 'bun:test'

void mock.module('electron', () => ({
  BrowserWindow: {
    getFocusedWindow: () => null,
    getAllWindows: () => []
  },
  dialog: {
    showSaveDialog: async () => ({ canceled: true })
  },
  net: {
    fetch: async () => new Response(null, { status: 500 })
  },
  session: {
    fromPartition: () => ({})
  }
}))

const { filenameFromDisposition } = await import('./download-binary')

describe('filenameFromDisposition', () => {
  it('decodes UTF-8 filenames from Content-Disposition', () => {
    expect(
      filenameFromDisposition("attachment; filename*=UTF-8''rapport%202026.pdf", 'fallback.pdf')
    ).toBe('rapport 2026.pdf')
    expect(
      filenameFromDisposition(
        'attachment; filename="ignored.pdf"; filename*=utf-8\'\'plan-apurement.docx; size=12',
        'fallback.docx'
      )
    ).toBe('plan-apurement.docx')
  })

  it('strips path traversal segments from POSIX and Windows paths', () => {
    expect(
      filenameFromDisposition("attachment; filename*=UTF-8''../../etc/passwd", 'fallback.bin')
    ).toBe('passwd')
    expect(
      filenameFromDisposition("attachment; filename*=UTF-8''..%2F..%2Fetc%2Fpasswd", 'fallback.bin')
    ).toBe('passwd')
    expect(
      filenameFromDisposition(
        "attachment; filename*=UTF-8''..%5C..%5Cwindows%5Csystem32%5Ccmd.exe",
        'fallback.bin'
      )
    ).toBe('cmd.exe')
  })

  it('falls back when the header is missing, malformed, or resolves to a dot segment', () => {
    expect(filenameFromDisposition(null, 'fallback.zip')).toBe('fallback.zip')
    expect(filenameFromDisposition('attachment; filename="plain.zip"', 'fallback.zip')).toBe(
      'fallback.zip'
    )
    expect(filenameFromDisposition("attachment; filename*=UTF-8''%E0%A4%A", 'fallback.zip')).toBe(
      'fallback.zip'
    )
    expect(filenameFromDisposition("attachment; filename*=UTF-8''..", 'fallback.zip')).toBe(
      'fallback.zip'
    )
    expect(filenameFromDisposition("attachment; filename*=UTF-8''.", 'fallback.zip')).toBe(
      'fallback.zip'
    )
    expect(filenameFromDisposition("attachment; filename*=UTF-8''%20%20", 'fallback.zip')).toBe(
      'fallback.zip'
    )
  })
})
