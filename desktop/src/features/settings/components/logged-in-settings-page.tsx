import { type Recording, startRecording } from '@pierre/shared/audio-recorder'
import type { InsuranceUiSettings } from '@pierre/shared/insurance'
import type { RelocationUiSettings } from '@pierre/shared/relocation'
import type { UserPrincipal } from '@pierre/shared/users'
import { useCallback, useEffect, useId, useState } from 'react'

import { useUiSettings } from '@/contexts/ui-settings-context'
import {
  DEFAULT_MORSE_SHORTCUT,
  resolveMorseSettings,
  shortcutFromEvent,
  shortcutLabels
} from '@/features/morse/shortcut'
import { IdentityField } from '@/features/settings/components/identity-field'
import {
  ActionRow,
  InsuranceSettingsField,
  SwitchRow
} from '@/features/settings/components/module-settings-fields'
import { RelocationSettingsField } from '@/features/settings/components/relocation-settings-field'
import { runAppUpdateCheck } from '@/features/settings/lib/app-version-check'
import {
  isMascotShape,
  MASCOT_SHAPES,
  type MascotLook,
  parseMascotColor,
  randomMascotLook
} from '@/mascot/look'
import { MascotSvg } from '@/mascot/mascot-svg'
import { serverApi } from '@/shared/api'
import { ChoiceTile } from '@/shared/components/choice-tile'
import { ConfirmDialog } from '@/shared/components/confirm-dialog'
import {
  DocumentPageShell,
  SaveBar,
  SettingsRow,
  SettingsRows,
  SettingsSection
} from '@/shared/components/document-layout'
import { SelectField } from '@/shared/components/form-fields'
import { Button } from '@/shared/components/ui/button'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle
} from '@/shared/components/ui/dialog'
import { Field, FieldDescription, FieldError, FieldLabel } from '@/shared/components/ui/field'
import { Input } from '@/shared/components/ui/input'
import { Kbd, KbdGroup } from '@/shared/components/ui/kbd'
import { RadioGroup, RadioGroupItem } from '@/shared/components/ui/radio-group'
import { Slider } from '@/shared/components/ui/slider'
import { Textarea } from '@/shared/components/ui/textarea'
import { toast } from '@/shared/components/ui/toast'
import { resolveInsuranceSettings } from '@/shared/lib/ui-settings/insurance'
import { resolveRelocationSettings } from '@/shared/lib/ui-settings/relocation'
import {
  FACTORY_UI_SETTINGS_FILE_CONTENT,
  isUiSettingsFileObject,
  listDroppedUiSettingsKeys,
  MASCOT_SIZE_RANGE,
  resolveMascotSettings,
  UI_SETTINGS_EXAMPLE
} from '@/shared/lib/ui-settings/schema'
import type { MorseSettings, Settings } from '@/shared/types/settings'

type MascotAppearance = MascotLook & { size: number }

const COLOR_FIELDS = [
  ['color', 'Couleur', 'Matière du corps. Les reflets se dérivent autour de cette teinte.'],
  ['badgeColor', 'Pastille', 'Signale une ou plusieurs notifications non lues.']
] as const

const CONFIRM_COPY = {
  reset: {
    title: 'Réinitialiser les paramètres d’usine ?',
    description: 'Vous serez déconnecté et l’application va recharger. Cette action est immédiate.',
    confirmLabel: 'Réinitialiser',
    confirmVariant: 'destructive' as const
  },
  logout: {
    title: 'Se déconnecter ?',
    description: 'Les modifications non enregistrées seront perdues.',
    confirmLabel: 'Se déconnecter',
    confirmVariant: 'default' as const
  }
}

function MascotField(p: {
  value: MascotAppearance & { enabled: boolean }
  onReload: () => Promise<void>
}) {
  const id = useId()
  const [toggling, setToggling] = useState(false)
  const [draft, setDraft] = useState<MascotAppearance | null>(null)
  const { enabled, ...current } = p.value
  const active = draft ?? current

  function sendLook({ shape, color, badgeColor, size }: MascotAppearance, persist: boolean) {
    return void Promise.all([
      window.api?.setMascotLook?.({ shape, color, badgeColor, persist }),
      window.api?.setMascotSize?.({ size, persist })
    ]).then(() => (persist ? p.onReload() : undefined))
  }

  function preview(next: MascotAppearance) {
    setDraft(next)
    sendLook(next, false)
  }
  function close(persist: boolean) {
    if (!draft) return
    setDraft(null)
    sendLook(persist ? draft : current, persist)
  }
  function toggleEnabled(next: boolean) {
    if (!window.api?.setMascotEnabled) return
    setToggling(true)
    void window.api
      .setMascotEnabled(next)
      .then(p.onReload)
      .finally(() => setToggling(false))
  }

  return (
    <SettingsSection id={`${id}-section`} title="Compagnon">
      <SettingsRows>
        <SwitchRow
          id={`${id}-sw`}
          title="Afficher sur le bureau"
          description="Icône flottante. Une pastille signale ce qui n’a pas été lu. Un clic ramène Pierre."
          checked={enabled}
          disabled={toggling}
          onChange={toggleEnabled}
        />
        {enabled ? (
          <ActionRow
            title="Modifier le compagnon"
            description="Forme, couleurs et taille sur le bureau."
            label="Modifier l’apparence"
            disabled={toggling}
            onClick={() => setDraft(current)}
          />
        ) : null}
      </SettingsRows>

      <Dialog open={draft !== null} onOpenChange={(open) => !open && close(false)}>
        <DialogContent
          viewport="form"
          showCloseButton={false}
          className="overflow-y-auto sm:max-w-2xl"
        >
          <DialogHeader>
            <DialogTitle>Modifier l’apparence</DialogTitle>
            <DialogDescription>
              Forme, couleurs et taille du compagnon sur le bureau.
            </DialogDescription>
          </DialogHeader>
          <div className="flex flex-col gap-4">
            <MascotSvg {...active} showPastille className="size-16" />
            <div className="flex gap-2">
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => preview({ ...active, ...randomMascotLook(active) })}
              >
                Aléatoire
              </Button>
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => preview(resolveMascotSettings())}
              >
                Réinitialiser
              </Button>
            </div>
            <Field>
              <FieldLabel id={`${id}-shape`}>Forme</FieldLabel>
              <FieldDescription>Silhouette du compagnon sur le bureau.</FieldDescription>
              <RadioGroup
                value={active.shape}
                aria-labelledby={`${id}-shape`}
                onValueChange={(n: unknown) => {
                  if (typeof n === 'string' && isMascotShape(n)) preview({ ...active, shape: n })
                }}
              >
                {MASCOT_SHAPES.map((shape) => {
                  const inputId = `${id}-shape-${shape}`
                  return (
                    <ChoiceTile
                      key={shape}
                      as="label"
                      htmlFor={inputId}
                      interactive
                      selected={active.shape === shape}
                      icon={
                        <MascotSvg
                          shape={shape}
                          color={active.color}
                          face={false}
                          className="size-4"
                        />
                      }
                      title={shape.charAt(0).toUpperCase() + shape.slice(1)}
                      signal={<RadioGroupItem value={shape} id={inputId} />}
                    />
                  )
                })}
              </RadioGroup>
            </Field>
            {COLOR_FIELDS.map(([key, label, desc]) => (
              <Field key={key}>
                <FieldLabel htmlFor={`${id}-${key}`}>{label}</FieldLabel>
                <FieldDescription>{desc}</FieldDescription>
                <Input
                  id={`${id}-${key}`}
                  type="color"
                  value={active[key]}
                  onChange={(e) => {
                    const next = parseMascotColor(e.target.value)
                    if (next) preview({ ...active, [key]: next })
                  }}
                />
              </Field>
            ))}
            <Field>
              <FieldLabel htmlFor={`${id}-size`}>
                Taille <span className="text-muted-foreground">{active.size} px</span>
              </FieldLabel>
              <Slider
                id={`${id}-size`}
                value={active.size}
                {...MASCOT_SIZE_RANGE}
                getAriaValueText={(_f, v) => `${v} px`}
                onValueChange={(v) =>
                  preview({
                    ...active,
                    size: typeof v === 'number' ? v : (v[0] ?? active.size)
                  })
                }
              />
            </Field>
          </div>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => close(false)}>
              Annuler
            </Button>
            <Button type="button" onClick={() => close(true)}>
              Enregistrer
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </SettingsSection>
  )
}

function MorseSettingsField(p: {
  settings: Settings
  onSettingsChange?: (settings: Settings) => void
}) {
  const id = useId()
  const m = resolveMorseSettings(p.settings.morse)
  const [devices, setDevices] = useState<MediaDeviceInfo[]>([])
  const [capturing, setCapturing] = useState(false)
  const [mic, setMic] = useState({ testing: false, sample: '', level: 0 })

  useEffect(() => {
    void navigator.mediaDevices
      ?.enumerateDevices?.()
      .then((l) => setDevices(l.filter((x) => x.kind === 'audioinput')))
  }, [])

  const persist = useCallback(
    async (patch: MorseSettings) => {
      const next = { ...p.settings, morse: { ...m, ...patch } }
      await window.api?.saveSettings(next)
      p.onSettingsChange?.(next)
    },
    [m, p]
  )

  useEffect(() => {
    if (!capturing) return
    function onKeyDown(e: KeyboardEvent) {
      e.preventDefault()
      if (e.key === 'Escape') return setCapturing(false)
      const shortcut = e.key === 'Backspace' ? DEFAULT_MORSE_SHORTCUT : shortcutFromEvent(e)
      if (!shortcut) return
      void persist({ shortcut })
      setCapturing(false)
    }
    window.addEventListener('keydown', onKeyDown, true)
    return () => window.removeEventListener('keydown', onKeyDown, true)
  }, [capturing, persist])

  async function testMic() {
    if (mic.testing) return
    setMic({ testing: true, sample: '', level: 0 })
    let rec: Recording | null = null
    try {
      await window.api?.requestMicrophoneAccess?.()
      rec = await startRecording(m.deviceId)
      const timer = window.setInterval(
        () => setMic((s) => ({ ...s, level: rec?.level() ?? 0 })),
        120
      )
      window.setTimeout(() => {
        window.clearInterval(timer)
        void rec?.stop().then(async (pcm) => {
          if (!pcm) return setMic({ testing: false, level: 0, sample: 'Aucun signal utilisable.' })
          if (!p.settings.url) return setMic({ testing: false, level: 0, sample: '' })
          const res = await serverApi.transcribeMorse({ url: p.settings.url, pcm })
          const sample =
            !res || 'error' in res
              ? (res?.error.message ?? 'La transcription MORSE a échoué.')
              : res.data.text.trim() || 'Aucun mot reconnu.'
          setMic({ testing: false, level: 0, sample })
        })
      }, 2000)
    } catch {
      rec?.cancel()
      setMic((s) => ({ ...s, testing: false }))
      toast.add({ title: 'Le microphone est inaccessible.', type: 'error' })
    }
  }

  const deviceItems = [
    { value: 'default', label: 'Par défaut du système' },
    ...devices.map((dev) => ({
      value: dev.deviceId,
      label: dev.label || 'Microphone'
    }))
  ]
  const micDesc = mic.testing
    ? mic.level > 0.08
      ? 'Signal reçu.'
      : 'Écoute…'
    : mic.sample || 'Deux secondes, puis la transcription.'
  const kbd = (
    <KbdGroup>
      {shortcutLabels(m.shortcut).map((l) => (
        <Kbd key={l}>{l}</Kbd>
      ))}
    </KbdGroup>
  )

  return (
    <SettingsSection id={`${id}-section`} title="MORSE">
      <SettingsRows>
        <SwitchRow
          id={`${id}-en`}
          title="Activer MORSE"
          description="Le serveur transcrit la voix dans le champ en cours. Rien n’est enregistré."
          checked={m.enabled}
          onChange={(enabled) => void persist({ enabled })}
        />
        {m.enabled ? (
          <>
            <SettingsRow
              title="Périphérique d’entrée"
              description="Microphone utilisé par MORSE."
              htmlFor={`${id}-dev`}
            >
              <SelectField
                id={`${id}-dev`}
                value={m.deviceId}
                items={deviceItems}
                placeholder="Par défaut du système"
                className="justify-self-end"
                onValueChange={(deviceId) => void persist({ deviceId })}
              />
            </SettingsRow>
            <ActionRow
              title="Confidentialité du microphone"
              description="Autorisation demandée par le système."
              label="Ouvrir les réglages"
              onClick={() => void window.api?.openMicrophoneSettings?.()}
            />
            <ActionRow
              title="Tester le microphone"
              description={micDesc}
              label="Tester le micro"
              disabled={mic.testing}
              onClick={() => void testMic()}
            />
            <ActionRow
              title="Raccourci"
              description={
                capturing
                  ? 'Appuyez sur le raccourci. Échap annule.'
                  : 'Déclenche MORSE dans le champ actif.'
              }
              label={kbd}
              ariaLabel="Modifier le raccourci MORSE"
              onClick={() => setCapturing(true)}
            />
            <SwitchRow
              id={`${id}-ptt`}
              title="Appuyer pour parler"
              description="Maintenir le raccourci pour parler. Relâcher transcrit."
              checked={m.pushToTalk}
              onChange={(pushToTalk) => void persist({ pushToTalk })}
            />
          </>
        ) : null}
      </SettingsRows>
    </SettingsSection>
  )
}

export type LoggedInSettingsPageProps = {
  settings: Settings
  user: UserPrincipal
  agentName: string
  onHome: () => void
  onUserChange: (user: UserPrincipal) => void
  onSettingsChange?: (settings: Settings) => void
  onLogout: () => void
}

export function LoggedInSettingsPage(p: LoggedInSettingsPageProps) {
  const id = useId()
  const { resetToFactory, save, settings: uiSettings, reload } = useUiSettings()
  const [file, setFile] = useState({
    text: FACTORY_UI_SETTINGS_FILE_CONTENT,
    dirty: false,
    error: ''
  })
  const [saving, setSaving] = useState(false)
  const [checking, setChecking] = useState(false)
  const [confirm, setConfirm] = useState<'reset' | 'logout' | null>(null)
  const [version, setVersion] = useState<string | null>(null)

  useEffect(() => {
    void window.api?.getAppVersion?.().then(setVersion)
  }, [])

  async function patchSection<K extends 'insurance' | 'relocation'>(
    key: K,
    value: K extends 'insurance' ? InsuranceUiSettings : RelocationUiSettings
  ) {
    if (!window.api?.getUiSettingsFile) return
    try {
      const parsed: unknown = JSON.parse(await window.api.getUiSettingsFile())
      if (isUiSettingsFileObject(parsed)) await save({ ...parsed, [key]: value })
    } catch {
      /* ignore */
    }
  }

  const loadFile = useCallback(async (force = false) => {
    const text = window.api?.getUiSettingsFile
      ? await window.api.getUiSettingsFile()
      : FACTORY_UI_SETTINGS_FILE_CONTENT
    setFile((current) => (!force && current.dirty ? current : { text, dirty: false, error: '' }))
  }, [])

  useEffect(() => {
    if (!file.dirty) void loadFile()
  }, [file.dirty, loadFile, uiSettings])

  async function runTask(task: () => Promise<void>, fallback: string, keepSaving = false) {
    setFile((s) => ({ ...s, error: '' }))
    setSaving(true)
    try {
      await task()
      if (!keepSaving) setSaving(false)
    } catch (e) {
      setFile((s) => ({
        ...s,
        error: e instanceof Error ? e.message : fallback
      }))
      setSaving(false)
    }
  }

  function handleSave() {
    if (!file.dirty) return
    void runTask(async () => {
      const parsed: unknown = JSON.parse(file.text)
      if (!isUiSettingsFileObject(parsed))
        throw new Error('Le fichier d’interface doit être un objet JSON.')
      const dropped = listDroppedUiSettingsKeys(parsed)
      await save(parsed)
      await loadFile(true)
      toast.add(
        dropped.length > 0
          ? {
              title: 'Paramètres enregistrés',
              description: `Clés ignorées : ${dropped.join(', ')}`,
              type: 'warning'
            }
          : { title: 'Paramètres enregistrés', type: 'success' }
      )
    }, 'JSON invalide. Vérifiez la syntaxe.')
  }

  function handleReset() {
    return void runTask(
      async () => {
        await window.api.logout()
        await resetToFactory()
        await window.api.resetWindowToFactory()
        await window.api.saveSettings({})
        window.location.reload()
      },
      'Impossible de réinitialiser. Réessayez.',
      true
    )
  }

  function checkUpdates() {
    setChecking(true)
    void runAppUpdateCheck(window.api, navigator.userAgent, navigator.platform, (t) =>
      toast.add({ title: t, type: 'info' })
    ).finally(() => setChecking(false))
  }

  const session = [p.settings.email, p.settings.url].filter(Boolean).join(' · ')
  function runConfirm() {
    const action = confirm
    setConfirm(null)
    if (action === 'reset') handleReset()
    else p.onLogout()
  }

  return (
    <DocumentPageShell
      title="Paramètres"
      onBack={p.onHome}
      afterMain={
        <ConfirmDialog
          open={confirm !== null}
          {...CONFIRM_COPY[confirm ?? 'logout']}
          onCancel={() => setConfirm(null)}
          onConfirm={runConfirm}
        />
      }
    >
      {p.settings.url && p.settings.email ? (
        <IdentityField
          url={p.settings.url}
          email={p.settings.email}
          agentName={p.agentName}
          preferredName={p.user.preferredName}
          onPreferredNameChange={(preferredName) => p.onUserChange({ ...p.user, preferredName })}
        />
      ) : null}
      <MascotField value={resolveMascotSettings(uiSettings)} onReload={reload} />
      {p.user.moduleIds.includes('insurance') ? (
        <InsuranceSettingsField
          value={resolveInsuranceSettings(uiSettings.insurance)}
          onPersist={(v) => patchSection('insurance', v)}
        />
      ) : null}
      {p.user.moduleIds.includes('relocation') ? (
        <RelocationSettingsField
          value={resolveRelocationSettings(uiSettings.relocation)}
          onPersist={(v) => patchSection('relocation', v)}
        />
      ) : null}
      <MorseSettingsField settings={p.settings} onSettingsChange={p.onSettingsChange} />

      <SettingsSection id={`${id}-app`} title="Application">
        <SettingsRows>
          <ActionRow
            title="Rechercher des mises à jour"
            description={version ?? undefined}
            disabled={checking}
            loading={checking}
            onClick={checkUpdates}
          />
          <ActionRow
            title="Se déconnecter"
            description={session || undefined}
            onClick={() => (file.dirty ? setConfirm('logout') : p.onLogout())}
          />
          <ActionRow
            title="Réinitialiser"
            description="Remet l’affichage d’usine, vous déconnecte, et recharge l’application."
            disabled={saving}
            onClick={() => setConfirm('reset')}
          />
        </SettingsRows>
      </SettingsSection>

      <SettingsSection id={`${id}-json-section`} title="Fichier d’interface">
        <Field data-invalid={file.error ? true : undefined}>
          <FieldLabel htmlFor={`${id}-json`} className="sr-only">
            Fichier d’interface
          </FieldLabel>
          <FieldDescription>
            JSON local : fenêtre, compagnon, tableau et panneaux. Enregistrer remplace le fichier
            entier. Partagez-le pour aligner l’affichage de l’équipe.
          </FieldDescription>
          <Textarea
            id={`${id}-json`}
            value={file.text}
            onChange={(e) => setFile({ text: e.target.value, dirty: true, error: '' })}
            spellCheck={false}
            aria-invalid={!!file.error}
            aria-describedby={file.error ? 'ui-settings-json-error' : undefined}
            aria-errormessage={file.error ? 'ui-settings-json-error' : undefined}
            placeholder={UI_SETTINGS_EXAMPLE}
            className="max-h-96"
          />
          {file.error ? <FieldError id="ui-settings-json-error">{file.error}</FieldError> : null}
          <SaveBar
            disabled={saving || !file.dirty}
            status={file.dirty ? 'Modifications à enregistrer' : 'Aucune modification'}
            onSave={handleSave}
          />
        </Field>
      </SettingsSection>
    </DocumentPageShell>
  )
}
