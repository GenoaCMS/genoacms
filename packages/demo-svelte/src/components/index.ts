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

/**
 * This consumer's components — ordinary Svelte components, which is the point.
 *
 * They take named props and know nothing about GenoaCMS beyond `Children`, which renders a slot.
 * The only GenoaCMS-shaped thing here is this record, keyed by published name.
 */
const components = {
  demoPage: DemoPage,
  demoSection: DemoSection,
  demoCard: DemoCard,
  demoNote: DemoNote,
  sitePage: SitePage,
  siteHero: Hero,
  siteStats: StatsBand,
  siteStat: Stat,
  siteMarquee: Marquee,
  siteSection: Section,
  siteGalaxy: GalaxySection,
  siteDuo: Duo,
  siteCarousel: Carousel,
  siteGrid: Grid,
  siteFeature: FeatureCard,
  siteSpeaker: SpeakerCard,
  siteAgendaItem: AgendaItem,
  siteTicket: TicketTier,
  siteFaq: FaqItem,
  siteContact: ContactCard
}

export { components }
