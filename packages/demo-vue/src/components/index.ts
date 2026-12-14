import DemoPage from './DemoPage.vue'
import DemoSection from './DemoSection.vue'
import DemoCard from './DemoCard.vue'
import DemoNote from './DemoNote.vue'
import SitePage from './site/SitePage.vue'
import Hero from './site/Hero.vue'
import StatsBand from './site/StatsBand.vue'
import Stat from './site/Stat.vue'
import Marquee from './site/Marquee.vue'
import Section from './site/Section.vue'
import Grid from './site/Grid.vue'
import FeatureCard from './site/FeatureCard.vue'
import SpeakerCard from './site/SpeakerCard.vue'
import AgendaItem from './site/AgendaItem.vue'
import TicketTier from './site/TicketTier.vue'
import FaqItem from './site/FaqItem.vue'
import ContactCard from './site/ContactCard.vue'
import GalaxySection from './site/GalaxySection.vue'
import Duo from './site/Duo.vue'
import Carousel from './site/Carousel.vue'
import type { Bindings } from '../genoa/GenoaComponent'

/**
 * This consumer's components — ordinary single-file Vue components, which is the point.
 *
 * They take named props and know nothing about GenoaCMS. The only GenoaCMS-shaped thing here is
 * `bindings`, which says which component each published name is.
 */
const bindings: Bindings = {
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

export { bindings }
