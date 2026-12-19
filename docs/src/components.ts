/**
 * MDX globals registry — components available inside MDX without `import`.
 * Wired via `<Content components={components} />` in collection routes.
 * Add new components here as you build (or install) them.
 */

import Hero from './components/Hero.astro'
import ModelBench from './components/ModelBench.astro'
import Render from './components/Render.astro'
import {
  Accordion,
  AccordionContent,
  AccordionGroup,
  AccordionTrigger
} from './components/ui/accordion'
import { Aside } from './components/ui/aside'
import { Badge } from './components/ui/badge'
import { Banner } from './components/ui/banner'
import { Card } from './components/ui/card'
import { CardGrid } from './components/ui/card-grid'
import { CodeGroup } from './components/ui/code-group'
import { CopyPrompt } from './components/ui/copy-prompt'
import { Embed } from './components/ui/embed'
import { FileTree } from './components/ui/file-tree'
import { Frame } from './components/ui/frame'
import { LinkButton } from './components/ui/link-button'
import { LinkCard } from './components/ui/link-card'
import { PackageManagers } from './components/ui/package-managers'
import { Step, Steps } from './components/ui/steps'
import { TabItem, Tabs } from './components/ui/tabs'

export const components = {
  Accordion,
  AccordionContent,
  AccordionGroup,
  AccordionTrigger,
  Aside,
  Badge,
  Banner,
  Card,
  CardGrid,
  CodeGroup,
  CopyPrompt,
  Embed,
  FileTree,
  Frame,
  Hero,
  LinkButton,
  LinkCard,
  ModelBench,
  PackageManagers,
  Render,
  Step,
  Steps,
  TabItem,
  Tabs
}
