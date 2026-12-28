import { loginFromEmail } from '@pierre/shared/activities'
import {
  isReservedDisplayName,
  normalizeDisplayName,
  normalizePreferredName
} from '@pierre/shared/user-preferences'
import {
  type ComponentProps,
  type PointerEvent,
  type ReactNode,
  useEffect,
  useId,
  useRef,
  useState
} from 'react'

import { serverApi } from '@/shared/api'
import { SettingsRows, SettingsSection } from '@/shared/components/document-layout'
import { Button } from '@/shared/components/ui/button'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle
} from '@/shared/components/ui/dialog'
import {
  Field,
  FieldContent,
  FieldDescription,
  FieldError,
  FieldLabel
} from '@/shared/components/ui/field'
import { Input } from '@/shared/components/ui/input'
import { Kbd } from '@/shared/components/ui/kbd'
import { Slider } from '@/shared/components/ui/slider'
import { toast } from '@/shared/components/ui/toast'
import { UserAvatar } from '@/shared/components/user-avatar'
import { useUserAvatar } from '@/shared/hooks/use-user-avatar'
import {
  AVATAR_ZOOM_MAX,
  AVATAR_ZOOM_MIN,
  clampPan,
  cropImageToWebpBlob
} from '@/shared/lib/avatar/crop-square'
import { bytesToDataUri } from '@/shared/lib/avatar/data-uri'
import { isComposingEnter } from '@/shared/lib/dom-utils'
import { applyLocalAvatar, fetchOrgUsers } from '@/shared/lib/org-users-cache'
import { cn } from '@/shared/lib/utils'

import { ActionRow } from './module-settings-fields'

const PREVIEW = 144
const SAVE_ERR = 'Impossible d’enregistrer l’identité.'
const API_ERR = 'Impossible d’enregistrer (API indisponible). Relancez l’application.'
const UNREADABLE_ERR =
  'Ce fichier n’est pas disponible en local (Drive, iCloud…). Copiez-le sur le Bureau, puis réessayez.'

type Photo = { url: string; width: number; height: number }
type Editor = {
  photo: Photo | null
  resetting: boolean
  zoom: number
  pan: { x: number; y: number }
}
const EMPTY: Editor = {
  photo: null,
  resetting: false,
  zoom: AVATAR_ZOOM_MIN,
  pan: { x: 0, y: 0 }
}
function clamp(ph: Photo, z: number, x: number, y: number) {
  const c = clampPan(ph.width, ph.height, z, x, y, PREVIEW)
  return { x: c.panX, y: c.panY }
}

function TextRow({
  id,
  label,
  desc,
  error,
  onCommit,
  ...input
}: Omit<ComponentProps<typeof Input>, 'onBlur' | 'onKeyDown'> & {
  id: string
  label: ReactNode
  desc: string
  error?: string
  onCommit: () => void
}) {
  const errId = `${id}-error`
  return (
    <Field orientation="horizontal">
      <FieldContent>
        <FieldLabel htmlFor={id}>{label}</FieldLabel>
        <FieldDescription>{desc}</FieldDescription>
      </FieldContent>
      <div className="flex min-w-0 flex-col gap-2">
        <Input
          id={id}
          spellCheck={false}
          aria-invalid={!!error}
          aria-describedby={error ? errId : undefined}
          aria-errormessage={error ? errId : undefined}
          onBlur={onCommit}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && !isComposingEnter(e)) {
              e.preventDefault()
              onCommit()
            }
          }}
          {...input}
        />
        {error ? <FieldError id={errId}>{error}</FieldError> : null}
      </div>
    </Field>
  )
}

export function IdentityField(p: {
  url: string
  email: string
  agentName: string
  preferredName: string | null
  onPreferredNameChange: (preferredName: string | null) => void
}) {
  const id = useId()
  const login = loginFromEmail(p.email)
  const photoUrl = useUserAvatar(p.email)
  const [hasAvatar, setHasAvatar] = useState(false)
  const [name, setName] = useState({ value: login, draft: login, error: '' })
  const [pref, setPref] = useState({
    value: p.preferredName,
    draft: p.preferredName ?? ''
  })
  const [saving, setSaving] = useState(false)
  const [editor, setEditor] = useState<Editor | null>(null)
  const dragRef = useRef<{
    x: number
    y: number
    panX: number
    panY: number
  } | null>(null)
  const imageRef = useRef<HTMLImageElement | null>(null)

  useEffect(() => {
    let off = false
    void fetchOrgUsers(p.url).then((users) => {
      const me = !off && users.find((u) => u.email.toLowerCase() === p.email.toLowerCase())
      if (!me) return
      setHasAvatar(me.hasAvatar)
      const next = me.displayName?.trim() || login
      setName({ value: next, draft: next, error: '' })
    })
    return () => {
      off = true
    }
  }, [p.url, p.email, login])

  async function runSave<T>(
    fn: (() => Promise<{ data?: T } | null | undefined>) | false,
    missing = SAVE_ERR
  ) {
    if (!fn) return (toast.add({ title: missing, type: 'error' }), null)
    setSaving(true)
    try {
      const data = (await fn())?.data
      if (data) return data
    } catch {
      /* toast below */
    } finally {
      setSaving(false)
    }
    return (toast.add({ title: SAVE_ERR, type: 'error' }), null)
  }

  function patchPref(patch: Parameters<typeof serverApi.patchMyPreferences>[0]) {
    return runSave(
      serverApi.patchMyPreferences && (() => serverApi.patchMyPreferences(patch)),
      API_ERR
    )
  }

  async function commitName() {
    const next = normalizeDisplayName(name.draft) ?? login
    const custom = next.toLowerCase() !== login.toLowerCase()
    if (custom && isReservedDisplayName(next, p.agentName)) {
      return setName((s) => ({
        ...s,
        error: `Ce nom est réservé à ${p.agentName}.`
      }))
    }
    setName((s) => ({ ...s, draft: next, error: '' }))
    if (next === name.value || saving) return
    const prev = name.value
    setName({ value: next, draft: next, error: '' })
    const data = await patchPref({
      url: p.url,
      displayName: custom ? next : null
    })
    const final = data?.displayName ?? prev
    setName({ value: final, draft: final, error: '' })
    if (data) applyLocalAvatar(p.email, undefined, data.displayName, p.url)
  }

  async function commitPref() {
    const next = normalizePreferredName(pref.draft)
    setPref((s) => ({ ...s, draft: next ?? '' }))
    if (next === pref.value || saving) return
    const prev = pref.value
    setPref({ value: next, draft: next ?? '' })
    const data = await patchPref({ url: p.url, preferredName: next })
    const final = data ? data.preferredName : prev
    setPref({ value: final, draft: final ?? '' })
    if (data) p.onPreferredNameChange(data.preferredName)
  }

  async function pickPhoto() {
    if (!window.api?.pickAvatarImage) {
      toast.add({ title: API_ERR, type: 'error' })
      return
    }
    try {
      const res = await window.api.pickAvatarImage()
      if (!res) return
      if (res.width < 1 || res.height < 1) {
        toast.add({ title: UNREADABLE_ERR, type: 'error' })
        return
      }
      const url = bytesToDataUri(new Uint8Array(res.buffer), res.type || 'image/png')
      setEditor({
        ...EMPTY,
        photo: { url, width: res.width, height: res.height }
      })
    } catch (e) {
      const unreadable = /UNREADABLE_AVATAR|ETIMEDOUT|EPERM|EACCES/i.test(
        e instanceof Error ? e.message : ''
      )
      toast.add({
        title: unreadable ? UNREADABLE_ERR : 'Impossible de lire cette image.',
        type: 'error'
      })
    }
  }

  async function saveAvatar() {
    let saved: { displayName: string; uri: string | null } | null = null
    if (editor?.resetting) {
      const d = await runSave(
        serverApi.patchMyPreferences &&
          (() => serverApi.patchMyPreferences({ url: p.url, avatar: null }))
      )
      if (d) saved = { displayName: d.displayName, uri: null }
    } else {
      const img = imageRef.current
      if (!editor || !img || img.naturalWidth < 1) {
        toast.add({
          title: 'Choisissez une photo avant d’enregistrer.',
          type: 'error'
        })
        return
      }
      saved = await runSave(
        Boolean(window.api?.uploadMyAvatar) &&
          (async () => {
            const blob = await cropImageToWebpBlob(
              img,
              editor.zoom,
              editor.pan.x,
              editor.pan.y,
              PREVIEW
            )
            const buffer = await blob.arrayBuffer()
            const type = blob.type || 'image/webp'
            const res = await window.api.uploadMyAvatar({
              url: p.url,
              name: type === 'image/jpeg' ? 'avatar.jpg' : 'avatar.webp',
              type,
              buffer
            })
            return res?.data
              ? {
                  data: {
                    displayName: res.data.displayName,
                    uri: bytesToDataUri(buffer, type)
                  }
                }
              : null
          })
      )
    }
    if (!saved) return
    applyLocalAvatar(p.email, saved.uri, saved.displayName, p.url)
    setHasAvatar(saved.uri !== null)
    setEditor(null)
  }

  const active = editor ?? EMPTY
  const { photo } = active
  const cover = photo ? (PREVIEW / Math.min(photo.width, photo.height)) * active.zoom : 1
  function onDown(e: PointerEvent<HTMLDivElement>) {
    if (!photo) return
    e.currentTarget.setPointerCapture(e.pointerId)
    dragRef.current = {
      x: e.clientX,
      y: e.clientY,
      panX: active.pan.x,
      panY: active.pan.y
    }
  }
  function onMove(e: PointerEvent<HTMLDivElement>) {
    const d = dragRef.current
    if (!d || !photo) return
    setEditor((s) =>
      s?.photo
        ? {
            ...s,
            pan: clamp(s.photo, s.zoom, d.panX + e.clientX - d.x, d.panY + e.clientY - d.y)
          }
        : s
    )
  }
  function onUp(e: PointerEvent<HTMLDivElement>) {
    if (e.currentTarget.hasPointerCapture(e.pointerId))
      e.currentTarget.releasePointerCapture(e.pointerId)
    dragRef.current = null
  }
  function onZoom(v: number | readonly number[]) {
    const zoom = typeof v === 'number' ? v : (v[0] ?? AVATAR_ZOOM_MIN)
    setEditor((s) => (s?.photo ? { ...s, zoom, pan: clamp(s.photo, zoom, s.pan.x, s.pan.y) } : s))
  }
  function onOpen(open: boolean, d: { reason: string }) {
    if (!open && !saving && d.reason !== 'focus-out' && d.reason !== 'outside-press')
      setEditor(null)
  }

  return (
    <SettingsSection id={`${id}-section`} title="Identité">
      <SettingsRows>
        <ActionRow
          title="Avatar"
          description="Photo affichée dans les timelines et les mentions."
          label="Modifier votre avatar"
          disabled={saving}
          onClick={() => setEditor(EMPTY)}
        />
        <TextRow
          id={`${id}-name`}
          label="Nom d’affichage"
          desc="Jusqu’à 80 caractères. Sans nom personnalisé, c’est la partie avant @ de votre email."
          value={name.draft}
          placeholder={login}
          autoComplete="nickname"
          maxLength={80}
          disabled={saving}
          error={name.error}
          onChange={(e) => setName((s) => ({ ...s, draft: e.target.value, error: '' }))}
          onCommit={() => void commitName()}
        />
        <TextRow
          id={`${id}-pref`}
          label={
            <>
              Comment souhaitez-vous que <Kbd>{p.agentName}</Kbd> vous appelle ?
            </>
          }
          desc="Utilisé lorsque l’application s’adresse directement à vous."
          value={pref.draft}
          placeholder="Camille"
          autoComplete="given-name"
          maxLength={40}
          disabled={saving}
          onChange={(e) => setPref((s) => ({ ...s, draft: e.target.value }))}
          onCommit={() => void commitPref()}
        />
      </SettingsRows>

      <Dialog disablePointerDismissal open={editor !== null} onOpenChange={onOpen}>
        <DialogContent showCloseButton={false} className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Modifier votre avatar</DialogTitle>
            <DialogDescription>
              Choisissez une photo et cadrez-la dans le cercle avant l’envoi.
            </DialogDescription>
          </DialogHeader>
          <div className="flex flex-col gap-4">
            <div
              className={cn(
                'border-border relative size-36 self-center overflow-hidden rounded-full border',
                photo && 'cursor-grab active:cursor-grabbing'
              )}
              onPointerDown={onDown}
              onPointerMove={onMove}
              onPointerUp={onUp}
              onPointerCancel={onUp}
            >
              {photo ? (
                <img
                  ref={imageRef}
                  src={photo.url}
                  alt=""
                  draggable={false}
                  className="pointer-events-none absolute top-1/2 left-1/2 max-w-none select-none"
                  style={{
                    width: photo.width * cover,
                    height: photo.height * cover,
                    transform: `translate(calc(-50% + ${active.pan.x}px), calc(-50% + ${active.pan.y}px))`
                  }}
                />
              ) : (
                <UserAvatar
                  photoUrl={active.resetting ? null : photoUrl}
                  name={name.value}
                  login={login}
                  className="size-36"
                />
              )}
            </div>
            {photo ? (
              <Field>
                <FieldLabel htmlFor={`${id}-zoom`}>Zoom</FieldLabel>
                <Slider
                  id={`${id}-zoom`}
                  min={AVATAR_ZOOM_MIN}
                  max={AVATAR_ZOOM_MAX}
                  step={0.05}
                  value={[active.zoom]}
                  onValueChange={onZoom}
                />
              </Field>
            ) : null}
            <div className="flex flex-wrap gap-2">
              <Button
                type="button"
                variant="outline"
                size="sm"
                disabled={saving}
                onClick={() => void pickPhoto()}
              >
                Choisir une photo
              </Button>
              <Button
                type="button"
                variant="outline"
                size="sm"
                disabled={saving || (!hasAvatar && !photo)}
                onClick={() => setEditor({ ...EMPTY, resetting: true })}
              >
                Réinitialiser
              </Button>
            </div>
          </div>
          <DialogFooter>
            <Button
              type="button"
              variant="outline"
              disabled={saving}
              onClick={() => setEditor(null)}
            >
              Annuler
            </Button>
            <Button type="button" disabled={saving} onClick={() => void saveAvatar()}>
              {saving ? 'Enregistrement…' : 'Enregistrer'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </SettingsSection>
  )
}
