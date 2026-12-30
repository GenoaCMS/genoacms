---
title: AI agents
---

An **agent** is an account for something that is not a person: an AI client such as Claude Code that
edits your components and compositions through the [Model Context Protocol](https://modelcontextprotocol.io)
(MCP). It does the clicking work of the editor: registering a component, describing its attributes,
writing its code, composing a composition node by node.

An agent is an account of its own, with roles like anyone's:

- **Its token is both identity and password.** There is no username and no session. The agent sends
  the token on every request to `/mcp`, and nowhere else.
- **Its subject is `agent:<name>`.** The prefix `agent:` is reserved. An identity provider that
  returns a subject starting with it is refused at sign-in with `invalid-credentials`, so an agent
  can never be confused with a person.
- **It cannot sign in to the CMS.** It has no password, no cookie and no screen. A person's email and
  password work on the sign-in page alone.
- **It does only what its roles let it do.** Every tool calls the same permission-checked services
  as the screens, so an agent can do nothing its grants would not let it do on a screen.

## Declaring agents in `genoa.config`

Agents are declared in `authentication.agents`, next to `providers`, keyed by subject. The token is a
[`secret()`](/guide/config/secrets) reference, never a plain value. Roles come from
`authorization.assignments`, as for people:

```ts
authentication: {
  providers: { /* people */ },
  cookieName: 'genoacms',
  agents: {
    'agent:site-builder': {
      label: 'Site builder',
      token: secret('GENOACMS_AGENT_SITE_BUILDER')
    }
  }
},
authorization: {
  roles: {
    'Composition builder': [
      { permission: 'components:read', resource: '*' },
      { permission: 'components:modify', resource: '*' },
      { permission: 'compositions:read', resource: '*' },
      { permission: 'compositions:structure_edit', resource: '*' },
      { permission: 'compositions:content_edit', resource: '*' }
    ]
  },
  assignments: {
    'agent:site-builder': ['Composition builder']
  }
}
```

`label` is shown wherever a person's email would be. As everywhere in Tier 1, a declared agent
cannot be changed or revoked from inside the CMS; change the config and deploy.

### The token

A declared token needs **at least 43 characters** and must not be shared with another agent. Generate
one with 32 random bytes, for example `openssl rand -base64 32 | tr '+/' '-_' | tr -d '='`. It is
checked for length, not for randomness.

The token is resolved when `/mcp` is first requested. If it is too short, or two agents share one,
every request to `/mcp` answers **503** and the error is logged; the rest of the CMS keeps running:

| Error | Cause |
| :--- | :--- |
| `authentication/agent-token-too-short:` | a token of fewer than 43 characters |
| `authentication/agent-token-shared:` | two agents with the same token |

A key that is not `agent:<name>`, with a name of lowercase letters, digits and hyphens, fails when
the config loads with `authentication/agent-subject-prefix:`.

## What an agent can hold

An agent never holds a configuration permission (`config:users:manage`, `config:roles:manage`,
`config:keys:manage`, `config:security:manage`, `config:webhooks:manage`) nor a grant of `*`. An
agent able to administer users or keys could make itself, or anyone, anything. A role exceeding this
ceiling is **refused, never trimmed**:

- In the config, assigning an agent such a role stops the server from starting, with
  `authorization/agent-ceiling: <subject> is assigned <role>, which grants permissions an agent cannot hold.`
- In the CMS, assigning such a role to an agent, or changing a role an agent holds so that it
  exceeds the ceiling, is refused with the same message.
- If an agent's roles exceed it anyway, as when a declared assignment names a stored role that was
  later widened, the agent resolves with no grants: every tool call is denied and the error is
  logged.

An agent with no roles can do nothing. Role changes take effect within `grantCacheSeconds`, as for
people (see [roles and permissions](/guide/authorization)).

**Publishing needs no rule of its own.** An agent publishes a component, or builds a composition, exactly
when its grants include `components:code` or `compositions:publish`. Give an agent neither and it can only
prepare work for a person to publish. The [tool reference](/reference/mcp) lists the permissions each
tool needs.

## Creating agents in the CMS

**Configuration → Roles and access** has an **Agents** section listing every agent, declared and
stored, by subject, label and roles. Declared agents are marked as declared in `genoa.config`.

With `config:users:manage` you can:

| Action | Effect |
| :--- | :--- |
| Add an agent | a name, a label and roles; the agent is `agent:<name>`, with a name matching `^[a-z0-9][a-z0-9-]{0,62}$` that no agent has taken; it gets a new token |
| Issue a new token | the previous token stops working |
| Change label or roles | as given, within the ceiling above |
| Revoke | the stored agent is removed |

Any action on a declared agent is refused with `agents/declared: <subject> is declared in genoa.config.`

A new token looks like `gat_…` and is **shown once**, with a note that it cannot be shown again.
GenoaCMS stores only its SHA-256, so a lost token is replaced, not recovered. Tokens do not expire:
a token is valid until you issue another or revoke the agent, and either takes effect at the next
request. Stored agents live in `.genoacms/security/agents.json`, a signed document like the users
manifest (see [what GenoaCMS stores](/guide/storage-layout)).

## Connecting a client

The endpoint is `POST <your CMS origin>/mcp`, with `Authorization: Bearer <token>`. It speaks MCP
over Streamable HTTP, protocol revision `2025-06-18`, **statelessly**: each request is one JSON-RPC
message answered with JSON, there is no session, and the server never streams or notifies. That is
what lets it run on Cloud Run, Lambda or Node alike. `GET` and `DELETE` answer 405.

A request without a valid token answers 401. Cookies are ignored on `/mcp`, and the `Authorization`
header is ignored everywhere else.

For Claude Code, as a project's `.mcp.json`:

```json
{
  "mcpServers": {
    "genoacms": {
      "type": "http",
      "url": "https://cms.example.com/mcp",
      "headers": { "Authorization": "Bearer ${GENOACMS_AGENT_TOKEN}" }
    }
  }
}
```

Other clients that support remote HTTP servers with custom headers take the same URL and header.
Keep the token in the client's environment or secret store, not in a committed file.

`tools/list` lists all [35 tools](/reference/mcp) whatever the agent's grants; a call the grants do
not allow answers `permission-denied:`.

### Results and errors

A successful call returns the tool's output as `structuredContent` and as JSON text. Every failure
comes back as a result with `isError: true` and one text.

A **refusal** is something the agent can act on: a denied permission, invalid input, a conflict, a
missing object. Its text says what was refused and starts with the error code, such as
`permission-denied:` or `conflict/modified-since:`. Arguments that do not match a tool's input schema
give `tools/invalid-arguments:`.

Any other failure gets a message of GenoaCMS's own, ending in a reference:

```text
tools/failed: The database could not be reached. It may be a short outage. A change may have been made
all the same, so read the object again before you repeat it. Reference: <id>
```

What the database, storage or secret store said is not sent to the agent. It is in the server log,
with the stack, under the reference: search the log for the id. The message names the likely cause,
which is not certain:

| The message starts with | Likely cause | Who acts |
| :--- | :--- | :--- |
| `database/unsupported-query:` | the database needs an index for the query | a developer or administrator adds the index |
| `storage/access-denied:` | the storage service refused access | an administrator checks the storage permissions |
| `collection/unverifiable:` | the signature of a collection's definition could not be verified | an administrator signs it again |
| `collection/unsearchable-field:` | a collection's definition marks a field that cannot be searched | a developer corrects it |
| `security-policy/damaged:` | the security policy is damaged | an administrator rewrites it on `/configuration/security` |
| `tools/failed: A service of the CMS is misconfigured` | wrong configuration, or a secret that cannot be read | an administrator checks the configuration |
| `tools/failed: The signing keys` | the signing keys cannot be used | an administrator checks them |
| `tools/failed: The … could not be reached` | a short outage of storage, the database or the secret store | retry later |
| `tools/failed: The storage service did not complete` | storage is unavailable or overloaded | retry later; an administrator if it persists |
| `tools/failed: The database did not complete` | the database is unavailable, or refuses the data or the query | check the data and retry; an administrator if it persists |
| `tools/failed: The secret store did not complete` | the secret store is unavailable or refuses access | an administrator checks it |
| `tools/failed: An unexpected error occurred` | anything else | whoever runs the CMS reads the log |

A failed call may still have changed something, so the agent should read the object again before it
repeats a change. Repeating `create_document` blindly could create a second document.

## Versions and conflicts

Every read tool returns a `version`, and every tool that changes that object takes it back. If a
person, or another agent, saved the object in between, nothing is written and the call fails with

```text
conflict/modified-since: <object> has changed since version <version>; read it again.
```

The agent reads the object again and redoes its change on what it finds. The screens carry a version
too, so a person and an agent editing one composition cannot overwrite each other silently.

Each change an agent makes is one step in the object's history, so a person can undo it on the
screens. Changing a composition's preview URL or webhook URLs is the exception, as it is on screen. GenoaCMS does not yet
record on the server which principal saved a draft; what an agent publishes names it as publisher.
