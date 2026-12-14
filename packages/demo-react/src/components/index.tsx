import type { ReactNode } from 'react'
import type { Bindings } from '../genoa/GenoaComponent'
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
 * thing in this file is `bindings`, which says which component each published name is.
 */

const DemoPage = ({ body }: { body: ReactNode }): ReactNode =>
  <main className={ui.demoPage}>{body}</main>

const DemoSection = ({ heading, content }: { heading: string, content: ReactNode }): ReactNode =>
  <section className={ui.demoSection}>
    <h2 className={ui.demoSectionHeading}>{heading}</h2>
    {content}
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

export { bindings, DemoPage, DemoSection, DemoCard, DemoNote }
