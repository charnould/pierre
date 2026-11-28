import { rename, unlink } from 'node:fs/promises'
import { dirname, join } from 'node:path'

const ROOT = import.meta.dir
const SOURCES = join(ROOT, 'sources')
export const INSTALLED = join(
  ROOT,
  '../../server/knowledge/Connaissances générales/Géographie/zipcodes.csv'
)

const REQUEST_TIMEOUT_MS = 30_000

const HEXASMAL_URL = 'https://data.laposte.fr/data-fair/api/v1/datasets/laposte-hexasmal/raw'
const COG_CATALOG_URL = 'https://www.insee.fr/fr/information/2560452'
const ZONE123_URL =
  'https://gitlab.com/pidila/sp-simulateurs-data/-/raw/master/donnees-de-reference/Zone123.json'
const ABC_DATASET_URL =
  'https://www.data.gouv.fr/api/1/datasets/liste-des-communes-selon-le-zonage-abc/'
const TLV_DATASET_URL =
  'https://www.data.gouv.fr/api/1/datasets/liste-des-communes-selon-le-zonage-tlv-1/'

export const HEXASMAL_PATH = join(SOURCES, 'hexasmal.csv')
export const COG_PATH = join(SOURCES, 'cog_ensemble.zip')
export const EPCI_PATH = join(SOURCES, 'epcicom.xlsx')
export const ABC_PATH = join(SOURCES, 'zonage-abc.csv')
export const ZONE123_PATH = join(SOURCES, 'zone123.json')
export const TLV_PATH = join(SOURCES, 'zonage-tlv.csv')
export const FRR_PATH = join(SOURCES, 'frr.csv')

export const SOURCE_PATHS = [
  HEXASMAL_PATH,
  COG_PATH,
  EPCI_PATH,
  ABC_PATH,
  ZONE123_PATH,
  TLV_PATH,
  FRR_PATH
] as const

type DatasetResource = {
  format: string
  title: string
  url: string
  lastModified: string
}

const readResource = (value: unknown): DatasetResource | undefined => {
  if (!value || typeof value !== 'object') return undefined
  const format = 'format' in value && typeof value.format === 'string' ? value.format : ''
  const title = 'title' in value && typeof value.title === 'string' ? value.title : ''
  const url = 'url' in value && typeof value.url === 'string' ? value.url : ''
  const lastModified =
    'last_modified' in value && typeof value.last_modified === 'string' ? value.last_modified : ''
  return url ? { format, title, url, lastModified } : undefined
}

const compareAsc = (left: string, right: string): number =>
  left < right ? -1 : left > right ? 1 : 0

const fetchRaw = (url: string, init?: RequestInit): Promise<Response> =>
  fetch(url, {
    redirect: 'follow',
    signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
    ...init
  })

const fetchChecked = async (url: string): Promise<Response> => {
  const response = await fetchRaw(url)
  if (!response.ok) throw new Error(`${response.status} ${url}`)
  return response
}

const fetchBytes = async (url: string): Promise<Uint8Array> =>
  new Uint8Array(await (await fetchChecked(url)).arrayBuffer())

const fetchText = async (url: string): Promise<string> => (await fetchChecked(url)).text()

const epciUrl = (year: number): string =>
  `https://www.collectivites-locales.gouv.fr/files/files/Etudes-et-statistiques/DESL/${year}/EPCI/epcicom${year}.xlsx`

const frrUrl = (year: number): string =>
  `https://www.observatoire-des-territoires.gouv.fr/outils/cartographie-interactive/api/v1/functions/GC_API_download.php?lang=fr&type=stat&dataset=frr&indic=codefrr&nivgeo=com${year}&format=csv`

const probeYears = (): number[] => {
  const currentYear = new Date().getFullYear()
  return [currentYear + 1, currentYear, currentYear - 1, currentYear - 2]
}

const isValidFrrCsv = (text: string): boolean => {
  const source = text.charCodeAt(0) === 0xfeff ? text.slice(1) : text
  const lines = source.split(/\r?\n/u).filter((line) => line.length > 0)
  return lines.length > 30_000 && lines[0] === 'codgeo;libgeo;codefrr'
}

const selectResource = (
  resources: DatasetResource[],
  accept: (resource: DatasetResource) => boolean,
  label: string
): DatasetResource => {
  const matches = resources
    .filter((resource) => resource.format === 'csv' && accept(resource))
    .sort((left, right) => {
      const byDate = compareAsc(right.lastModified, left.lastModified)
      return byDate === 0 ? compareAsc(left.url, right.url) : byDate
    })
  const selected = matches[0]
  if (!selected) throw new Error(`${label}: no CSV resource matched`)
  return selected
}

const discoverCog = async (): Promise<{ year: string; url: string }> => {
  const cogPage = await fetchText(COG_CATALOG_URL)
  const vintages: Array<{ year: string; href: string }> = []
  for (const match of cogPage.matchAll(
    /Millésime (20\d{2})[\s\S]{0,500}?href="(\/fr\/information\/\d+)/gu
  )) {
    const year = match[1]
    const href = match[2]
    if (year && href) vintages.push({ year, href })
  }
  const latest = vintages.reduce<{ year: string; href: string } | undefined>(
    (best, candidate) => (!best || candidate.year > best.year ? candidate : best),
    undefined
  )
  if (!latest) throw new Error(`no COG millésime on ${COG_CATALOG_URL}`)
  const detailUrl = new URL(latest.href, 'https://www.insee.fr').href
  const detailHtml = await fetchText(detailUrl)
  const zipHrefs = [...detailHtml.matchAll(/href="([^"]*cog_ensemble_\d{4}_csv\.zip)"/gu)]
    .map((match) => match[1])
    .filter((href): href is string => Boolean(href))
  const zipHref = zipHrefs[0]
  if (zipHrefs.length !== 1 || !zipHref) {
    throw new Error(`expected one cog_ensemble CSV zip on ${detailUrl}, found ${zipHrefs.length}`)
  }
  return { year: latest.year, url: new URL(zipHref, detailUrl).href }
}

const discoverEpci = async (): Promise<{ year: number; url: string }> => {
  const probes = await Promise.all(
    probeYears().map(async (year) => {
      const url = epciUrl(year)
      try {
        const response = await fetchRaw(url, { method: 'HEAD' })
        return response.ok ? { year, url } : undefined
      } catch {
        return undefined
      }
    })
  )
  const found = probes.find((probe) => probe !== undefined)
  if (!found) throw new Error('no DGCL epcicom workbook responded 200')
  return found
}

const discoverDataGouvCsv = async (
  datasetUrl: string,
  accept: (resource: DatasetResource) => boolean,
  label: string
): Promise<DatasetResource> => {
  const payload: unknown = await (await fetchChecked(datasetUrl)).json()
  if (
    !payload ||
    typeof payload !== 'object' ||
    !('resources' in payload) ||
    !Array.isArray(payload.resources)
  ) {
    throw new Error(`invalid ${label} dataset payload from ${datasetUrl}`)
  }
  const resources = payload.resources
    .map(readResource)
    .filter((resource): resource is DatasetResource => resource !== undefined)
  return selectResource(resources, accept, label)
}

const discoverFrr = async (): Promise<{ year: number; body: string }> => {
  // Probe sequentially from newest to oldest so we download only one full CSV.
  for (const year of probeYears()) {
    try {
      const response = await fetchRaw(frrUrl(year))
      if (!response.ok) continue
      const body = await response.text()
      if (isValidFrrCsv(body)) return { year, body }
    } catch {
      continue
    }
  }
  throw new Error('no FRR communal CSV with header codgeo;libgeo;codefrr and > 30000 lines')
}

export const writeAtomic = async (path: string, data: Uint8Array | string): Promise<void> => {
  const temp = join(dirname(path), `.tmp-${Bun.randomUUIDv7()}`)
  try {
    await Bun.write(temp, data)
    await rename(temp, path)
  } catch (error) {
    await unlink(temp).catch(() => {})
    throw error
  }
}

export const requireFile = async (path: string): Promise<void> => {
  const file = Bun.file(path)
  if (!(await file.exists()) || file.size === 0) {
    throw new Error(`missing ${path}; run without --offline to download the sources`)
  }
}

export const downloadSources = async (): Promise<void> => {
  const [cog, epci, abc, tlv, frr] = await Promise.all([
    discoverCog(),
    discoverEpci(),
    discoverDataGouvCsv(
      ABC_DATASET_URL,
      (resource) => /ensemble.*communes/iu.test(resource.title),
      'zonage ABC'
    ),
    discoverDataGouvCsv(TLV_DATASET_URL, () => true, 'zonage TLV'),
    discoverFrr()
  ])

  console.log(`hexasmal  ${HEXASMAL_URL}`)
  console.log(`cog       ${cog.year}  ${cog.url}`)
  console.log(`epci      ${epci.year}  ${epci.url}`)
  console.log(`abc       ${abc.lastModified}  ${abc.title}  ${abc.url}`)
  console.log(`zone123   ${ZONE123_URL}`)
  console.log(`tlv       ${tlv.lastModified}  ${tlv.title}  ${tlv.url}`)
  console.log(`frr       ${frr.year}  ${frrUrl(frr.year)}`)

  // Fetch every source before writing any file so a partial network failure leaves sources/ intact.
  const [hexasmalBytes, cogBytes, epciBytes, abcBytes, zone123Bytes, tlvBytes] = await Promise.all([
    fetchBytes(HEXASMAL_URL),
    fetchBytes(cog.url),
    fetchBytes(epci.url),
    fetchBytes(abc.url),
    fetchBytes(ZONE123_URL),
    fetchBytes(tlv.url)
  ])

  await Promise.all([
    writeAtomic(HEXASMAL_PATH, hexasmalBytes),
    writeAtomic(COG_PATH, cogBytes),
    writeAtomic(EPCI_PATH, epciBytes),
    writeAtomic(ABC_PATH, abcBytes),
    writeAtomic(ZONE123_PATH, zone123Bytes),
    writeAtomic(TLV_PATH, tlvBytes),
    writeAtomic(FRR_PATH, frr.body)
  ])
}
