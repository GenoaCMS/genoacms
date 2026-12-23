---
title: Passkeys
---

GenoaCMS can keep people's passkeys itself and sign them in with them. A passkey is a key that a phone,
a computer or a security key holds, and unlocks with a fingerprint, a face or a PIN. With passkeys an
instance needs no other way to sign in.

## Setting it up

Add `passkeys` to the `authentication` stanza of the config:

```ts
authentication: {
  cookieName: '__session',
  providers: {},
  passkeys: { origin: 'https://cms.example.com' }
}
```

| Member | |
| :--- | :--- |
| `origin` | The address people open the CMS at: the scheme, the host name and the port, with no path. It is `https`, or `http://localhost`, and never an IP address |
| `label` | Names the entry on the login page. Default `Passkey` |

`providers` may be empty, or hold other ways to sign in beside passkeys. No provider of your own can be
called `passkey`.

Give the first person a role. A passkey user is `passkey:<subject>`, where you choose the subject:

```ts
authorization: {
  assignments: { 'passkey:filip': ['Administrator'] }
}
```

Deploy, or start, the instance with this config.

## Making a setup link

```bash
genoa passkey-link filip --config genoa.config/production.ts
```

In a terminal the command asks which email GenoaCMS should show for a person declared in the config.
The last line it prints is the link:

```text
https://cms.example.com/passkey#…
```

The command works on the instance of the config you name, and needs its secrets and storage. It makes a
link only for somebody the instance knows: a person declared in `authorization.assignments`, or a user
of the instance.

Send the link to the person yourself. Whoever opens it can set up a passkey for that account, so send it
where only they read it. It works once and for 24 hours. GenoaCMS stores only its hash, so it cannot be
shown again.

## Setting up and signing in

1. The person opens the link on the device they want to sign in with.
2. The page says whose account it is. They name the device and press **Create passkey**, and the device
   asks for their fingerprint, face or PIN.
3. The login page opens. **Sign in with a passkey** signs them in.

The page needs JavaScript, and a browser that can create passkeys.

## When a device is lost, or the link expired

Make a new link with `genoa passkey-link`. It replaces the person's open link, and adds a passkey when it
is used. The person's other passkeys stay, the one on a lost device included: nobody can yet remove a
single passkey. To end a lost one, reset all of them.

To stop somebody from signing in at all, remove their roles and their user account.

## Starting again

```bash
genoa passkey-reset --config genoa.config/production.ts
```

It asks to confirm, and then every passkey, every open setup link and every session signed in with a
passkey ends. Everyone needs a new link. Use it after a passkey may be in somebody else's hands, or when
the stored passkeys are damaged: then nobody can sign in with one, and the setup page says that passkeys
are unavailable.

## Rotating the root

[`genoa rotate-root`](/guide/cli#Key-rotation) does the same to passkeys as a reset. Make new setup links
after it. If it says that the passkeys could not be reset, run `genoa passkey-reset`.

## One host name

A passkey belongs to the host name of `origin`. After a move to another host name, the old passkeys do not
work there, and everyone needs a new link.
