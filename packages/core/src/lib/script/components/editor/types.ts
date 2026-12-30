import type { ComponentHeaderReference } from '../componentHeader/component/types'
import type { Targets, TargetSource } from './targets'

type ComponentReference = string
type ComponentCode = string
/**
 * The language a component is authored in.
 *
 * An open string, not a fixed list. Languages are supplied by adapters declared in `genoa.config`,
 * so a closed union here would mean that adding one required editing the CMS — which is the opposite
 * of what the adapters are for. An unrecognized value is caught when the adapter is resolved, and
 * the error says which languages are configured.
 */
type ComponentLanguage = string

interface ComponentCreation {
  name: string,
}

interface ComponentDeletion extends ComponentCreation {
  uid: ComponentHeaderReference
}

// COMPONENTS.CODE-1
interface ComponentDefinition {
  uid: ComponentReference,
  language: ComponentLanguage,
  targets: Targets
}

// COMPONENTS.CODE-8
interface DefinitionFromBefore extends TargetSource {
  uid: ComponentReference,
  language: ComponentLanguage
}

interface Component extends ComponentCreation {
  uid: ComponentReference,
}

interface ComponentCodeChange {
  uid: ComponentReference,
  body: string
}

export type {
  ComponentCreation,
  ComponentDeletion,
  ComponentReference,
  ComponentCode,
  ComponentLanguage,
  ComponentDefinition,
  DefinitionFromBefore,
  Component,
  ComponentCodeChange
}
