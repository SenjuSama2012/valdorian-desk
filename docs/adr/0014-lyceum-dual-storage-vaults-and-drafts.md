# 14. Lyceum keeps Desk Drafts and Mounted Vaults as coequal storage worlds

Date: 2026-12-20

## Status

Accepted

## Context

Lyceum supports both SQLite-backed **Desk Drafts** (end-to-end encrypted via `SyncCodec`, tagged, and reachable by Desk MCP tools) and OS-backed **Mounted Vaults** (local Obsidian or Hermes agent `.md` folders watched live via `VaultWatcher`). Card `#211` asked whether SQLite Drafts should be deprecated in favor of a single local folder or kept alongside mounted vaults.

## Decision

Keep both **Desk Drafts (SQLite)** and **Mounted Vaults (`.md` on disk)** as first-class storage worlds in Lyceum:

- Remember the user's last active vault (`"desk"` or a mounted `vault_id`) per device in `RoomUiState`.
- Provide explicit 1-click **Copy to Vault** (from Desk Drafts) and **Copy to Desk Drafts** (from Mounted Vaults) actions so notes move cleanly between E2EE-synced drafts and local Obsidian/Hermes folders.
- Route **Wikilink Auto-Spawn** to whichever writable storage world is currently active (the active Read-Write vault's current folder, or Desk Drafts when viewing Desk Drafts).

## Consequences

- E2EE multi-device draft sync (`SyncCodec`) and Desk MCP draft tools remain unbroken without introducing a second filesystem sync protocol.
- Obsidian and Hermes agent vaults remain native plain-Markdown folders on disk with zero proprietary database lock-in.
- Users never lose their place when returning to Lyceum because the active vault selection persists per device.
