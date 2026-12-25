const storageResource = {
  type: 'object',
  title: 'storageResource',
  properties: {
    bucket: {
      type: 'string'
    },
    name: {
      type: 'string'
    }
  }
}
const nullableStorageResource = {
  title: 'storageResource',
  oneOf: [
    storageResource,
    {
      type: 'null'
    }
  ]
}

function globalReference ({ type = 'string', format }) {
  const refType = {
    type: 'object',
    title: 'globalReference',
    properties: {
      database: {
        type: 'string'
      },
      collection: {
        type: 'string'
      },
      id: {
        type
      }
    }
  }
  if (format) refType.properties.id.format = format
  return refType
}

// Foreign key; the target collection is `x-reference`, leaving `description` for documentation (COLLECTIONS.CATALOG-5)
function reference ({ type = 'string', format, collection }) {
  const refType = {
    type,
    title: 'reference',
    'x-reference': collection
  }
  if (format) refType.format = format
  return refType
}

export {
  storageResource,
  nullableStorageResource,
  globalReference,
  reference
}
