export type DictationSettings = {
  enabled?: boolean
  /** `default` or a `MediaDeviceInfo.deviceId`. */
  deviceId?: string
  /** Chord such as `Alt+Space`, stored from `KeyboardEvent.code`. */
  shortcut?: string
  pushToTalk?: boolean
}

export type Settings = {
  url?: string
  email?: string
  /** Slugs of individually read update articles. */
  updatesReadSlugs?: string[]
  /** Include activities authored by the signed-in user in the activity center. */
  showOwnActivity?: boolean
  /** Canonical `@login` authors followed in the activity center. */
  followedActivityAuthors?: string[]
  dictation?: DictationSettings
}
