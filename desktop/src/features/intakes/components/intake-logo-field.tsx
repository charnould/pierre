import { pngTooLargeMessage } from '@pierre/shared/png'
import { Trash2 } from 'lucide-react'
import { useId, useRef, useState } from 'react'

import { FileDrop } from '@/shared/components/file-drop'
import { Button } from '@/shared/components/ui/button'
import { Field, FieldDescription, FieldError, FieldLabel } from '@/shared/components/ui/field'
import { bytesToBase64 } from '@/shared/lib/base64'
import { INTAKE_MAX_LOGO_BYTES, validateTransparentPng } from '@/shared/types/intakes'

const MAX_LOGO_KB = Math.round(INTAKE_MAX_LOGO_BYTES / 1024)

type IntakeLogoFieldProps = {
  previewUrl: string | null
  hasLogo: boolean
  onReplace: (base64: string) => void
  onRemove: () => void
}

export function IntakeLogoField({
  previewUrl,
  hasLogo,
  onReplace,
  onRemove
}: IntakeLogoFieldProps) {
  const inputId = useId()
  const [error, setError] = useState<string | null>(null)
  const readSeqRef = useRef(0)

  async function handleFiles(files: File[]) {
    const file = files[0]
    if (!file) return

    const seq = (readSeqRef.current += 1)
    if (file.size > INTAKE_MAX_LOGO_BYTES) {
      setError(pngTooLargeMessage(INTAKE_MAX_LOGO_BYTES))
      return
    }

    let bytes: Uint8Array
    try {
      bytes = new Uint8Array(await file.arrayBuffer())
    } catch {
      if (seq === readSeqRef.current) setError('Impossible de lire le fichier sélectionné.')
      return
    }
    if (seq !== readSeqRef.current) return

    const checked = validateTransparentPng(bytes)
    if (!checked.ok) {
      setError(checked.message)
      return
    }
    setError(null)
    onReplace(bytesToBase64(bytes))
  }

  function handleRemove() {
    readSeqRef.current += 1
    setError(null)
    onRemove()
  }

  return (
    <Field data-invalid={error ? true : undefined}>
      <FieldLabel htmlFor={inputId}>Logo (PNG transparent, optionnel)</FieldLabel>
      <FieldDescription>
        Affiché au-dessus du formulaire public (PNG avec transparence, {MAX_LOGO_KB} Ko max).
      </FieldDescription>
      <div className="flex min-w-0 items-center gap-2">
        {previewUrl ? (
          <img
            src={previewUrl}
            alt="Aperçu du logo"
            className="h-12 w-auto max-w-48 shrink-0 object-contain"
          />
        ) : null}
        <FileDrop
          id={inputId}
          className="min-w-0 flex-1"
          accept="image/png,.png"
          placeholder="Déposer le PNG"
          invalid={Boolean(error)}
          onFiles={(files) => void handleFiles(files)}
        />
        {hasLogo ? (
          <Button type="button" variant="outline" onClick={handleRemove}>
            <Trash2 data-icon="inline-start" />
            Retirer
          </Button>
        ) : null}
      </div>
      <FieldError>{error}</FieldError>
    </Field>
  )
}
