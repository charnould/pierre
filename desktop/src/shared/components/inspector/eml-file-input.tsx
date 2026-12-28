import type { RefObject } from 'react'

export function EmlFileInput({
  inputRef,
  disabled,
  onFile
}: {
  inputRef: RefObject<HTMLInputElement | null>
  disabled?: boolean
  onFile: (file: File) => void
}) {
  return (
    // eslint-disable-next-line no-restricted-syntax -- Approved desktop/DESIGN.md sr-only eml file input
    <input
      ref={inputRef}
      type="file"
      accept=".eml"
      className="sr-only"
      tabIndex={-1}
      aria-label="Fichier .eml"
      disabled={disabled}
      onChange={(e) => {
        const file = e.target.files?.[0]
        e.target.value = ''
        if (file) onFile(file)
      }}
    />
  )
}
