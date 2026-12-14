import type { ReactNode } from 'react'
import { Children } from '@genoacms/react'
import type { ResolvedNode } from '@genoacms/sdk'
import { ui } from '@genoacms/demo-support/ui'
import { SitePage, Hero, StatsBand, Stat, Marquee, Section, Grid, FeatureCard, SpeakerCard, AgendaItem, TicketTier, FaqItem, ContactCard } from './site'
import { GalaxySection } from './GalaxySection'
import { Duo } from './Duo'
import { Carousel } from './Carousel'

/**
 * This consumer's components — ordinary React components, which is the point.
 *
 * They take **named props** and know nothing about GenoaCMS. A React developer writes these the way
 * they write anything else: hooks, state, context, all of it available. The only GenoaCMS-shaped
 * things in this file are `Children`, which renders a slot, and `components`, keyed by published name.
 */

const DemoPage = ({ body }: { body: readonly ResolvedNode[] }): ReactNode =>
  <main className={ui.demoPage}><Children nodes={body} /></main>

const DemoSection = ({ heading, content }: { heading: string, content: readonly ResolvedNode[] }): ReactNode =>
  <section className={ui.demoSection}>
    <h2 className={ui.demoSectionHeading}>{heading}</h2>
    <Children nodes={content} />
  </section>

const DemoCard = ({ title, body }: { title: string, body: string }): ReactNode =>
  <article className={ui.demoCard}>
    <h3 className={ui.demoCardTitle}>{title}</h3>
    <p className={ui.demoCardBody}>{body}</p>
  </article>

const DemoNote = ({ text, order }: { text: string, order: number }): ReactNode =>
  <aside className={ui.demoNote}>
    <span className={ui.demoNoteOrder}>{order}</span>
    <p className={ui.demoNoteText}>{text}</p>
  </aside>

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

export { components, DemoPage, DemoSection, DemoCard, DemoNote }
