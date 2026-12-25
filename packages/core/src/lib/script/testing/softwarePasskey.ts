import { createHash, generateKeyPairSync, randomBytes, sign, type KeyObject } from 'node:crypto'
import type { AuthenticationResponseJSON } from '@genoacms/contracts/authentication'

type Algorithm = 'ES256' | 'EdDSA' | 'RS256'

/** `ES384` is one core does not offer (PASSKEYS.KEY-9). */
type DeviceAlgorithm = Algorithm | 'ES384'

interface AskedAnswer { challenge: string, rpId: string, origin: string, subject: string }

/** What a test makes wrong: any member of the client data, the flags, the counter, the handle, the domain that is hashed, or the key that signs. */
interface ChangedAnswer {
  clientData?: Record<string, unknown>
  flags?: number
  counter?: number
  userHandle?: string | null
  hashedDomain?: string
  signedBy?: SoftwarePasskey
}

interface SoftwarePasskey {
  id: string
  /** COSE, base64url, as PASSKEYS.KEY-1 stores it. */
  publicKey: string
  answer: (asked: AskedAnswer, changed?: ChangedAnswer) => AuthenticationResponseJSON
  created: (asked: AskedAnswer, changed?: ChangedAnswer) => CreatedResponse
}

/** A `RegistrationResponseJSON` with the attestation `none`. */
interface CreatedResponse {
  id: string
  rawId: string
  type: 'public-key'
  authenticatorAttachment: 'platform'
  clientExtensionResults: Record<string, never>
  response: { attestationObject: string, clientDataJSON: string, transports: string[] }
}

interface Device {
  publicKey: Buffer
  sign: (data: Buffer) => Buffer
}

const USER_PRESENT = 0x01
const USER_VERIFIED = 0x04
const ATTESTED_CREDENTIAL = 0x40

const UNSIGNED = 0
const NEGATIVE = 1
const BYTES = 2
const TEXT = 3
const MAP = 5

const signers = new WeakMap<SoftwarePasskey, Device['sign']>()

function cborHead (major: number, value: number): Buffer {
  const type = major << 5
  if (value < 24) return Buffer.from([type | value])
  if (value < 0x100) return Buffer.from([type | 24, value])
  return Buffer.from([type | 25, value >> 8, value & 0xff])
}

const cborInteger = (value: number): Buffer =>
  value < 0 ? cborHead(NEGATIVE, -1 - value) : cborHead(UNSIGNED, value)

const cborBytes = (bytes: Buffer): Buffer => Buffer.concat([cborHead(BYTES, bytes.length), bytes])

const cborText = (text: string): Buffer =>
  Buffer.concat([cborHead(TEXT, Buffer.byteLength(text)), Buffer.from(text, 'utf8')])

const cborNamed = (members: Array<[string, Buffer]>): Buffer => Buffer.concat([
  cborHead(MAP, members.length),
  ...members.flatMap(([name, value]) => [cborText(name), value])
])

const cborValue = (value: number | Buffer): Buffer => typeof value === 'number' ? cborInteger(value) : cborBytes(value)

const coseKey = (members: Array<[number, number | Buffer]>): Buffer => Buffer.concat([
  cborHead(MAP, members.length),
  ...members.flatMap(([label, value]) => [cborInteger(label), cborValue(value)])
])

function jwkMember (key: KeyObject, name: 'x' | 'y' | 'n' | 'e'): Buffer {
  return Buffer.from(key.export({ format: 'jwk' })[name] as string, 'base64url')
}

function es256Device (): Device {
  const { publicKey, privateKey } = generateKeyPairSync('ec', { namedCurve: 'P-256' })
  return {
    publicKey: coseKey([[1, 2], [3, -7], [-1, 1], [-2, jwkMember(publicKey, 'x')], [-3, jwkMember(publicKey, 'y')]]),
    sign: data => sign('sha256', data, { key: privateKey, dsaEncoding: 'der' })
  }
}

function es384Device (): Device {
  const { publicKey, privateKey } = generateKeyPairSync('ec', { namedCurve: 'P-384' })
  return {
    publicKey: coseKey([[1, 2], [3, -35], [-1, 2], [-2, jwkMember(publicKey, 'x')], [-3, jwkMember(publicKey, 'y')]]),
    sign: data => sign('sha384', data, { key: privateKey, dsaEncoding: 'der' })
  }
}

function edDsaDevice (): Device {
  const { publicKey, privateKey } = generateKeyPairSync('ed25519')
  return {
    publicKey: coseKey([[1, 1], [3, -8], [-1, 6], [-2, jwkMember(publicKey, 'x')]]),
    sign: data => sign(null, data, privateKey)
  }
}

function rs256Device (): Device {
  const { publicKey, privateKey } = generateKeyPairSync('rsa', { modulusLength: 2048 })
  return {
    publicKey: coseKey([[1, 3], [3, -257], [-1, jwkMember(publicKey, 'n')], [-2, jwkMember(publicKey, 'e')]]),
    sign: data => sign('sha256', data, privateKey)
  }
}

const DEVICES: Record<DeviceAlgorithm, () => Device> =
  { ES256: es256Device, ES384: es384Device, EdDSA: edDsaDevice, RS256: rs256Device }

const sha256 = (data: string | Buffer): Buffer => createHash('sha256').update(data).digest()

const userHandleOf = (subject: string): string => sha256(Buffer.from(subject, 'utf8')).toString('base64url')

function counterBytes (counter: number): Buffer {
  const bytes = Buffer.alloc(4)
  bytes.writeUInt32BE(counter)
  return bytes
}

const authenticatorData = (rpId: string, { flags, counter, hashedDomain }: ChangedAnswer): Buffer => Buffer.concat([
  sha256(hashedDomain ?? rpId),
  Buffer.from([flags ?? USER_PRESENT | USER_VERIFIED]),
  counterBytes(counter ?? 0)
])

const clientDataJson = (type: string, { challenge, origin }: AskedAnswer, { clientData }: ChangedAnswer): Buffer =>
  Buffer.from(JSON.stringify({ type, challenge, origin, crossOrigin: false, ...clientData }), 'utf8')

function handleMember (subject: string, { userHandle }: ChangedAnswer): { userHandle?: string } {
  if (userHandle === null) return {}
  return { userHandle: userHandle ?? userHandleOf(subject) }
}

function answerOf (id: string, ownSigner: Device['sign'], asked: AskedAnswer, changed: ChangedAnswer): AuthenticationResponseJSON {
  const signer = changed.signedBy === undefined ? ownSigner : signers.get(changed.signedBy) as Device['sign']
  const data = authenticatorData(asked.rpId, changed)
  const client = clientDataJson('webauthn.get', asked, changed)
  return {
    id,
    rawId: id,
    type: 'public-key',
    authenticatorAttachment: 'platform',
    clientExtensionResults: {},
    response: {
      authenticatorData: data.toString('base64url'),
      clientDataJSON: client.toString('base64url'),
      signature: signer(Buffer.concat([data, sha256(client)])).toString('base64url'),
      ...handleMember(asked.subject, changed)
    }
  }
}

function lengthBytes (length: number): Buffer {
  const bytes = Buffer.alloc(2)
  bytes.writeUInt16BE(length)
  return bytes
}

function attestedCredential (id: string, publicKey: Buffer): Buffer {
  const credentialId = Buffer.from(id, 'base64url')
  const anyModel = Buffer.alloc(16)
  return Buffer.concat([anyModel, lengthBytes(credentialId.length), credentialId, publicKey])
}

function creationData (id: string, publicKey: Buffer, rpId: string, changed: ChangedAnswer): Buffer {
  const flags = (changed.flags ?? USER_PRESENT | USER_VERIFIED) | ATTESTED_CREDENTIAL
  return Buffer.concat([authenticatorData(rpId, { ...changed, flags }), attestedCredential(id, publicKey)])
}

const attestationNone = (data: Buffer): Buffer => cborNamed([
  ['fmt', cborText('none')],
  ['attStmt', cborNamed([])],
  ['authData', cborBytes(data)]
])

function createdOf (id: string, publicKey: Buffer, asked: AskedAnswer, changed: ChangedAnswer): CreatedResponse {
  const attestation = attestationNone(creationData(id, publicKey, asked.rpId, changed))
  return {
    id,
    rawId: id,
    type: 'public-key',
    authenticatorAttachment: 'platform',
    clientExtensionResults: {},
    response: {
      attestationObject: attestation.toString('base64url'),
      clientDataJSON: clientDataJson('webauthn.create', asked, changed).toString('base64url'),
      transports: ['internal']
    }
  }
}

/** A passkey as a device holds it, made with `node:crypto` alone. */
function softwarePasskey (algorithm: DeviceAlgorithm = 'ES256'): SoftwarePasskey {
  const device = DEVICES[algorithm]()
  const id = randomBytes(32).toString('base64url')
  const passkey: SoftwarePasskey = {
    id,
    publicKey: device.publicKey.toString('base64url'),
    answer: (asked, changed = {}) => answerOf(id, device.sign, asked, changed),
    created: (asked, changed = {}) => createdOf(id, device.publicKey, asked, changed)
  }
  signers.set(passkey, device.sign)
  return passkey
}

export { softwarePasskey, userHandleOf, USER_PRESENT, USER_VERIFIED }
export type { SoftwarePasskey, AskedAnswer, ChangedAnswer, CreatedResponse, Algorithm }
