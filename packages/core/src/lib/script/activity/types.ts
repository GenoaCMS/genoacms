interface ActivityRecordBase {
  timestamp: number
}
interface StorageActivityRecord extends ActivityRecordBase {
  type: 'storage',
  sessionId: string,
  bucket: string,
  path: string
}
interface CollectionsActivityRecord extends ActivityRecordBase {
  type: 'collections',
  collection: string,
  document: string
}
interface ComponentHeaderActivityRecord extends ActivityRecordBase {
  type: 'componentHeader',
  componentId: string,
  componentName: string
}
interface ComponentCodeActivityRecord extends ActivityRecordBase {
  type: 'componentCode',
  componentId: string,
  componentName: string
}
interface CompositionActivityRecord extends ActivityRecordBase {
  type: 'composition',
  compositionId: string,
  compositionName: string
}
type ActivityRecord = StorageActivityRecord
| CollectionsActivityRecord
| ComponentHeaderActivityRecord
| ComponentCodeActivityRecord
| CompositionActivityRecord

export type {
  StorageActivityRecord,
  CollectionsActivityRecord,
  ComponentHeaderActivityRecord,
  ComponentCodeActivityRecord,
  CompositionActivityRecord,
  ActivityRecord
}
