import { type MakeResult, renameReleaseArtifacts } from './forge/rename-release-artifacts.ts'

const PLATFORM_ICONS: Partial<Record<NodeJS.Platform, string>> = {
  darwin: 'src/assets/icons/macos/icon',
  win32: 'src/assets/icons/windows/icon',
  linux: 'src/assets/icons/linux/icons/512x512'
}

const PLATFORM_ICON = PLATFORM_ICONS[process.platform]

export default {
  packagerConfig: {
    asar: true,
    name: 'pierre',
    executableName: 'pierre',
    appBundleId: 'com.pierre.hlm',
    extendInfo: {
      NSMicrophoneUsageDescription:
        'Pierre utilise le microphone uniquement lors de la dictée vocale.'
    },
    appCategoryType: 'public.app-category.productivity',
    icon: PLATFORM_ICON,
    // Ad-hoc signing on macOS: transforms the "damaged app" Gatekeeper hard-block
    // into an "unidentified developer" warning that users can bypass via right-click > Open.
    // A proper Apple Developer ID certificate + notarization would remove this warning entirely.
    ...(process.platform === 'darwin' && { osxSign: { identity: '-' } }),
    extraResource: [
      'dist/report',
      'src/assets/fonts',
      ...(process.platform === 'win32' ? ['src/assets/icons/windows/icon.ico'] : []),
      ...(process.platform === 'linux' ? ['src/assets/icons/linux/icons/512x512.png'] : [])
    ],
    ignore: [
      /node_modules/,
      /^\/src\//,
      /^\/electron\//,
      /^\/preload\//,
      /^\/forge\//,
      /^\/test\//,
      /^\/scripts\//,
      /^\/build(?:-plugin|\.test)?\.ts$/,
      /^\/dev(?:\.test)?\.ts$/,
      /^\/forge\.config\.ts$/,
      /^\/tsconfig\.json$/,
      /^\/bunfig\.toml$/,
      /^\/components\.json$/,
      /^\/dist\/report\//,
      /^\/\.agents\//,
      /^\/(?:index|mascot)\.html$/,
      /\.DS_Store$/,
      /\.md$/i,
      /\.gitignore$/
    ]
  },
  makers: [
    {
      name: '@electron-forge/maker-dmg',
      platforms: ['darwin'],
      config: { icon: 'src/assets/icons/macos/icon.icns' }
    },
    {
      name: '@electron-forge/maker-zip',
      platforms: ['darwin']
    },
    {
      name: '@electron-forge/maker-squirrel',
      platforms: ['win32'],
      config: {
        name: 'pierre',
        setupExe: 'pierre-win32-setup.exe',
        setupIcon: 'src/assets/icons/windows/icon.ico',
        iconUrl:
          'https://raw.githubusercontent.com/charnould/pierre/master/desktop/src/assets/icons/windows/icon.ico',
        noDelta: true
      }
    }
  ],
  hooks: {
    postMake: async (_forgeConfig: unknown, makeResults: MakeResult[]) =>
      renameReleaseArtifacts(makeResults)
  }
}
