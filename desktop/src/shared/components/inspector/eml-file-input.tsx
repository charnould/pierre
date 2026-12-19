import type { RefObject } from 'react'

type EmlFileInputProps = {
  inputRef: RefObject<HTMLInputElement | null>
  disabled?: boolean
  onFile: (file: File) => void
}

/** Sélecteur invisible de fichier `.eml` partagé par les Inspectors (Impayés, Réclamations, Relocation). */
export function EmlFileInput({ inputRef, disabled, onFile }: EmlFileInputProps) {
  return (
    <input
      ref={inputRef}
      type="file"
      accept=".eml"
      className="sr-only"
      tabIndex={-1}
      aria-label="Fichier .eml"
      disabled={disabled}
      onChange={(event) => {
        const file = event.target.files?.[0]
        event.target.value = ''
        if (file) onFile(file)
      }}
    />
  )
}
