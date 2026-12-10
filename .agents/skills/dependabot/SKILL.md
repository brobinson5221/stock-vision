---
name: dependabot
description: Create, review, or troubleshoot GitHub Dependabot configuration, update grouping, schedules, private registries, alerts, and dependency-update pull requests. Use for Dependabot-specific dependency maintenance.
license: MIT
---

# Dependabot configuration and management

Distinguish Dependabot alerts, security-update PRs, and scheduled version-update PRs. Version-update configuration and applicable security-update options live in the repository's `.github/dependabot.yml` (or supported `.yaml` equivalent) on the default branch; enabling alerts/security updates and triage policy may also require repository settings. A YAML file alone does not prove these settings are enabled.

## Inspect the actual repository

Read existing configuration, manifests, lockfiles, workspaces, standalone packages, target branches, and current update problems. Use GitHub's current official documentation through Context7 for ecosystem support and version-sensitive options, especially GitHub Enterprise Server. Do not infer an ecosystem solely from an extension or copy every entry from a generic table.

Preserve existing policy and cover real manifest directories without duplicate/overlapping entries for the same update target. Use version 2 and the supported ecosystem value, one `directory` or `directories` selector, and an appropriate schedule per ordinary update entry. Group-level schedules can supply scheduling for supported multi-ecosystem groups. Single directory selectors do not support globs; plural directories support documented glob patterns.

For npm/pnpm/yarn inspect workspace and lockfile ownership. For uv, Bun, Compose, pre-commit, SDK, and other evolving integrations confirm current supported values and target-platform availability. Use `/` for GitHub Actions manifests where documented. Verify actual directory matches instead of adding an overly broad recursive pattern.

## Configure only useful options

Choose a cadence, timezone, PR limit, and grouping strategy consistent with repository needs. Infer reasonable defaults from existing configuration and state material assumptions; do not add labels, assignees, milestones, registries, ignores, or target branches that do not exist or were not requested.

Groups are ordered: the first matching group wins. Use patterns/exclusions, dependency-type, and semantic-version filters where supported. Distinguish `applies-to: security-updates` from the default version-update grouping. Do not exclude major security fixes by blindly copying a patch/minor-only example. Explain any deliberate ignore, cooldown, or filtering choice and its coverage implications.

For supported cross-directory or multi-ecosystem grouping, check current semantics and required fields. Multi-ecosystem assignments require the supported patterns and group reference. Do not imply every group feature works for every ecosystem, version, or update type.

Version-update PR limits and schedules are not controls for the timing/total count of security-update PRs. Setting the version-update PR limit to zero does not itself enable security updates. Security updates normally target the default branch; a custom version-update target does not automatically carry its policy over.

Private registries use the appropriate registry type and scoped Dependabot secrets. Never hardcode a token or reveal resolved secrets. Do not enable insecure external manifest-code execution as a generic fix; inspect the risk and authorization before granting it.

## Read detailed references when needed

- For configuration keys and candidate ecosystem mappings, read [the YAML reference](references/dependabot-yml-reference.md). It is a pinned reference snapshot, not proof that every feature exists on the current host.
- For a relevant starting pattern, read [configuration examples](references/example-configs.md), then adapt paths, identities, schedule, and grouping order to the repository.
- For requested PR management, read [PR commands](references/pr-commands.md) and verify current supported commands and their effects before acting.

## PR management and scanning

Read current PR state and existing manual commits before suggesting or performing a rebase/recreate. Recreate, special skip markers, ignore/unignore commands, and rebases may discard edits or change future coverage. Do not comment, merge, close, reopen, dismiss alerts, modify repository settings, or enable auto-merge without task authorization. Leave merging to the user under their existing preference.

Discover dependency-scanning capabilities actually available in the current agent. The source's Copilot Advanced Security plugin, slash commands, toolset headers, and copilot CLI flags are not dependencies of this repository's agents or proof that scanning tools are installed. Use appropriate connected tools or existing project scanners when available; otherwise explain the precise limitation. Do not install plugins, change MCP configuration, or claim a clean vulnerability scan solely from valid YAML.

## Validate and report

Parse YAML, inspect option spelling/types against current documentation or available schema tooling, and verify directory coverage, registry references, required schedules, group matches, and preserved existing rules. Check representative dependencies against ordered groups, including exclusions. YAML parsing alone does not establish acceptance by Dependabot.

Run available repository configuration checks. When authorized configuration is deployed to the default branch, inspect observed Dependabot update logs or PRs to verify runtime behavior. Report local validation separately from hosted results, alert visibility, enabled settings, and dependency scans. Installing this skill does not configure any repository or publish a change.
