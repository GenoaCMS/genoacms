---
type: former-ids
---

# Former IDs

| Former | Now |
| :-- | :-- |
| `A` | `ACTIVITY` |
| `ACT` | `ACTIVITY.RECORD` |
| `LOG` | `ACTIVITY.LOG` |
| `M` | `MINIO` |
| `MIO` | `MINIO.STORAGE` |
| `T` | `AGENT` |
| `AGT` | `AGENT.ACCOUNT` |
| `MCP` | `AGENT.ENDPOINT` |
| `TOL` | `AGENT.TOOL` |
| `Z` | `ACCESS` |
| `ROL` | `ACCESS.SCREEN` |
| `GRT` | `ACCESS.GRANT` |
| `MAN` | `ACCESS.MANIFEST` |
| `TIR` | `ACCESS.DECLARATION` |
| `RES` | `ACCESS.RESOLUTION` |
| `ADM` | `ACCESS.CHANGE` |
| `ENF` | `ACCESS.CHECK` |
| `P` | `BUILD` |
| `BLD` | `BUILD.RUN` |
| `ART` | `BUILD.ARTIFACT` |
| `VND` | `BUILD.VENDOR` |
| `TGT` | `BUILD.NODE` |
| `L` | `CLI` |
| `CLI` | `CLI.COMMAND` |
| `O` | `COLLECTIONS` |
| `COL` | `COLLECTIONS.CATALOG` |
| `DOC` | `COLLECTIONS.DOCUMENT` |
| `LST` | `COLLECTIONS.LIST` |
| `EDT` | `COLLECTIONS.EDITOR` |
| `PCK` | `COLLECTIONS.PICKER` |
| `N` | `COMPONENTS` |
| `CMP` | `COMPONENTS.CATALOG` |
| `SRC` | `COMPONENTS.CODE` |
| `HIS` | `COMPONENTS.HISTORY` |
| `PUB` | `COMPONENTS.PUBLICATION` |
| `PGE` | `COMPONENTS.COMPOSITION` |
| `TRE` | `COMPONENTS.TREE` |
| `DRF` | `COMPONENTS.PREVIEW` |
| `K` | `CONFIG` |
| `CFG` | `CONFIG.FILE` |
| `LDR` | `CONFIG.LOADER` |
| `D` | `HOST` |
| `HST` | `HOST.SERVICE` |
| `I` | `IDENTITY` |
| `PWH` | `IDENTITY.PASSWORD` |
| `IDS` | `IDENTITY.STORE` |
| `X` | `PASSKEYS` |
| `PKY` | `PASSKEYS.KEY` |
| `F` | `SDK` |
| `INI` | `SDK.INIT` |
| `TRD` | `SDK.READ` |
| `PBL` | `SDK.PUBLICATION` |
| `RSL` | `SDK.RESOLVE` |
| `RND` | `SDK.RENDER` |
| `FWK` | `SDK.FRAMEWORK` |
| `PRV` | `SDK.PREVIEW` |
| `S` | `SECRETS` |
| `REF` | `SECRETS.REFERENCE` |
| `DST` | `SECRETS.DEVSTORE` |
| `V` | `SHELL` |
| `SHL` | `SHELL.PAGE` |
| `Y` | `SIGNING` |
| `ENV` | `SIGNING.ENVELOPE` |
| `REG` | `SIGNING.REGISTRY` |
| `VFY` | `SIGNING.VERIFY` |
| `POL` | `SIGNING.POLICY` |
| `KEY` | `SIGNING.SCREEN` |
| `B` | `STORAGE` |
| `STS` | `STORAGE.BUCKET` |
| `BRW` | `STORAGE.BROWSER` |
| `WH` | `WEBHOOKS` |
| `EVT` | `WEBHOOKS.EVENT` |
| `DLV` | `WEBHOOKS.DELIVERY` |
| `HKS` | `WEBHOOKS.SETTINGS` |
| `W` | `AWS` |
| `AWS` | `AWS.SHARED` |
| `DDB` | `AWS.DATABASE` |
| `LMB` | `AWS.DEPLOYMENT` |
| `CWL` | `AWS.LOGGING` |
| `ASM` | `AWS.SECRETS` |
| `OBJ` | `AWS.STORAGE` |
| `G` | `GCP` |
| `COM` | `GCP.SHARED` |
| `FAUTH` | `GCP.FIRESTORE` |
| `AUTH` | `GCP.SIGNIN` |
| `DB` | `GCP.DATABASE` |
| `DEP` | `GCP.DEPLOYMENT` |
| `ADP` | `GCP.SVELTEKIT` |
| `CLG` | `GCP.LOGGING` |
| `SEC` | `GCP.SECRETS` |
| `STO` | `GCP.STORAGE` |
| `C` | `CONTRACT` |
| `MOD` | `CONTRACT.ADAPTER` |
| `AUTHN` | `CONTRACT.SIGNIN` |
| `CONF` | `CONTRACT.CONFORMANCE` |
| `DATA` | `CONTRACT.DATABASE` |
| `LOGS` | `CONTRACT.LOGGING` |
| `STOR` | `CONTRACT.STORAGE` |

## Changed since

A code that was renamed after the migration to workflow 6.0. The numbers did not change. The checkers read only the table above, so
a commit, a changelog or a pull request with the older code is looked up here.

- `COMPONENTS.PAGE` is `COMPONENTS.COMPOSITION` since 2026-12-27: `COMPONENTS.PAGE-4` is `COMPONENTS.COMPOSITION-4`. A commit ahead of RFC-0095, which calls pages compositions, renamed it. `SHELL.PAGE` is about web pages, and stays.
