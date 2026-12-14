import DemoPage from './DemoPage.svelte'
import DemoSection from './DemoSection.svelte'
import DemoCard from './DemoCard.svelte'
import DemoNote from './DemoNote.svelte'
import SitePage from './site/SitePage.svelte'
import Hero from './site/Hero.svelte'
import StatsBand from './site/StatsBand.svelte'
import Stat from './site/Stat.svelte'
import Marquee from './site/Marquee.svelte'
import Section from './site/Section.svelte'
import Grid from './site/Grid.svelte'
import FeatureCard from './site/FeatureCard.svelte'
import SpeakerCard from './site/SpeakerCard.svelte'
import AgendaItem from './site/AgendaItem.svelte'
import TicketTier from './site/TicketTier.svelte'
import FaqItem from './site/FaqItem.svelte'
import ContactCard from './site/ContactCard.svelte'
import GalaxySection from './site/GalaxySection.svelte'
import Duo from './site/Duo.svelte'
import Carousel from './site/Carousel.svelte'
import type { Bindings } from '../genoa/context'

/**
 * This consumer's components — ordinary Svelte components, which is the point.
 *
 * They take named props and know nothing about GenoaCMS; a slot arrives as a snippet, which is what
 * a Svelte developer expects children to be. The only GenoaCMS-shaped thing here is this map.
 */
const bindings: Bindings = {
  demoPage: DemoPage as never,
  demoSection: DemoSection as never,
  demoCard: DemoCard as never,
  demoNote: DemoNote as never,
  sitePage: SitePage as never,
  siteHero: Hero as never,
  siteStats: StatsBand as never,
  siteStat: Stat as never,
  siteMarquee: Marquee as never,
  siteSection: Section as never,
  siteGalaxy: GalaxySection as never,
  siteDuo: Duo as never,
  siteCarousel: Carousel as never,
  siteGrid: Grid as never,
  siteFeature: FeatureCard as never,
  siteSpeaker: SpeakerCard as never,
  siteAgendaItem: AgendaItem as never,
  siteTicket: TicketTier as never,
  siteFaq: FaqItem as never,
  siteContact: ContactCard as never
}

export { bindings }
