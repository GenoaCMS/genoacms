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

## Adding a person

A person can also be added while the instance runs, in **Configuration**, **Roles and access**.

1. Press **Add account**, choose the provider `passkey`, and give an email and roles. There is no subject
   to fill in: GenoaCMS makes it.
2. On the card of the new account, press **Create setup link**.
3. Send the link to the person. It is shown once, works once and for 24 hours.

Making a link needs both `config:users:manage` and `config:roles:manage`, because whoever opens it becomes
that person. When roles are locked, no accounts can be added and no links made there. For a person declared
in the config, use `genoa passkey-link`.

A wrong email is corrected by removing the account and adding it again.

## My passkeys

Somebody signed in with a passkey finds **My passkeys** in **Configuration**, whatever their roles. It
lists their passkeys by name, with the day each was added.

- **Add a device:** give it a name and press **Add**. The browser asks where to keep the new passkey.
- **Remove a device:** press **Remove** and confirm. They are signed out everywhere, this browser included,
  and sign in again with a passkey that is left. The only passkey cannot be removed: add another one first.

Adding and removing need a sign-in in the last 10 minutes. Later than that the page offers **Sign in again** instead. After
removing a passkey, wait 10 seconds before you sign in again. A sign-in before that ends early, and has to
be done once more.

A removed passkey no longer signs anybody in. A session that is already open can still be used until its
access token expires, at most 15 minutes by default, but it cannot change passkeys.

To add a phone from a computer, choose the phone when the browser asks, and scan the QR code it shows. To
add another computer, sign in there first, with a phone or a security key, and add it there. Without either,
a manager makes a setup link with **Create setup link**, or an operator with `genoa passkey-link`. A browser
that cannot create passkeys says so.

## When a device is lost, or the link expired

**A device is lost, and the person has another.** They sign in on the other one and remove the lost one in
**My passkeys**.

**The only device is lost.** A manager makes a new link with **Create setup link**, or an operator with
`genoa passkey-link`. The person sets up a new passkey, signs in with it and removes the lost one.

**A link expired.** Make a new one. It replaces the open link, and the person's passkeys stay.

## When an account is compromised

Nobody can remove the passkeys of somebody else. Take the account's roles away first: that stops what needs
a permission quickly. Then remove the account. Nobody can sign in to it any more, and its sessions end at
their next renewal. When a stranger may have added a passkey, add a new account for the person: it has none
of the old passkeys.

A person declared in the config is changed in the config and deployed. Give them a new subject there, or
reset all passkeys.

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
