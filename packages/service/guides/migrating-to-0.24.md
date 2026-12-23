---
title: Migrating to 0.24
---

# Migrating to jeeves-meta 0.24

## `pathPrefix` takes a full directory path

`GET /metas?pathPrefix=` (the SDK's `listMetas`, the plugin's `meta_list`) used to match its text anywhere in a meta's path. It now returns the metas in that directory or below it:

- **Give the full path**, drive included, as the service returns paths: `j:/domains/github`. Part of a path (`github/`) now matches nothing. The answer is then an empty list, not an error.
- **Folder names are matched whole**: `j:/domains/git` leaves out `j:/domains/github`.
- **Case matters**, the drive letter's too, as before. Backslashes and a trailing slash don't.

Look for scripts and prompts that pass part of a path. Upgrade the OpenClaw plugin along with the service: up to 0.20.0, its `meta_list` tool gives `"github/"` as an example.
