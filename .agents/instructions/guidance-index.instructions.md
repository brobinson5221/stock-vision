# Repository-local guidance

Part of [AGENTS.md](../../AGENTS.md) and binding the same way.

For Impeccable frontend work, use [PRODUCT.md](../../PRODUCT.md) as the product brief
and follow the shared code-first setting. Keep hook registration, consent, and
scan caches local to the developer's environment.

Use the linked project copies for matching work unless the user specifies another
source. Read only applicable instruction files and skill entrypoints, then any
supporting references that task needs. Do not load the entire toolkit for every
request. These files supplement project rules and do not grant tool access or
authorization. Global copies are not required.

| When working on | Read and follow |
| --- | --- |
| Codebase context or changes across files | [context-engineering](context-engineering.instructions.md) |
| Library/tool documentation through Context7 | [context7](context7.instructions.md) |
| Code and its comments | [self-explanatory-code-commenting](self-explanatory-code-commenting.instructions.md) |
| Application code, interfaces, dependencies, or configuration | [update-docs-on-code-change](update-docs-on-code-change.instructions.md) |
| A scoped diff, PR, commit, or source review | [code-review-generic](code-review-generic.instructions.md) |
| Markdown editing or review | [markdown](markdown.instructions.md) |
| GitHub Actions workflows | [github-actions-ci-cd-best-practices](github-actions-ci-cd-best-practices.instructions.md) |
| Python library research or implementations using it | [codexer](codexer.instructions.md) |
| Browser HTML/CSS, styling, or colors | [html-css-style-color-guide](html-css-style-color-guide.instructions.md) |
| TypeScript Playwright specs, fixtures, or page objects | [playwright-typescript](playwright-typescript.instructions.md) |
| Dockerfiles, builds, Compose, or container configuration | [containerization-docker-best-practices](containerization-docker-best-practices.instructions.md) |
| AGENTS.md or custom instruction files | [instructions](instructions.instructions.md) |
| Reusable prompts or instruction authoring | [prompt](prompt.instructions.md) |

| Task | Local skill entrypoint |
| --- | --- |
| Plan or revise multi-step work | [planning-and-task-breakdown](../skills/planning-and-task-breakdown/SKILL.md) |
| Claim a checklist task before starting it | [claim-task](../skills/claim-task/SKILL.md) |
| Log a deploy, migration, collector switch, or acceptance | [record-hosted-event](../skills/record-hosted-event/SKILL.md) |
| Plan a multi-file refactor before implementation | [refactor-plan](../skills/refactor-plan/SKILL.md) |
| Repair imports, paths, or links after a file move | [repair-moved-file-references](../skills/repair-moved-file-references/SKILL.md) |
| Name, validate, or create a branch | [conventional-branch](../skills/conventional-branch/SKILL.md) |
| Write a commit message | [commit-message-storyteller](../skills/commit-message-storyteller/SKILL.md) |
| Review code/configuration changes | [ponytail-review](../skills/ponytail-review/SKILL.md) |
| Review the other agent's PR before the owner merges | [cross-review](../skills/cross-review/SKILL.md) |
| Prepare a PR body or submission | [pr](../skills/pr/SKILL.md), [create-pr](../skills/create-pr/SKILL.md) |
| Build or modify frontend UI | [frontend-ui-engineering](../skills/frontend-ui-engineering/SKILL.md) |
| Browser HTML/CSS/JavaScript behavior | [modern-web-guidance](../skills/modern-web-guidance/SKILL.md); use bundled guides first |
| React component implementation or review | [react-best-practices](../skills/react-best-practices/SKILL.md); apply React/Vite-relevant rules |
| Debug a browser flow interactively | [playwright](../skills/playwright/SKILL.md); use the frontend verification guide for automated tests |
| Configure or troubleshoot dependency updates in GitHub | [dependabot](../skills/dependabot/SKILL.md) |
| Supabase products, CLI, or MCP work | [supabase](../skills/supabase/SKILL.md); hosted writes still need the owner's approval |
| SQL, schema, or migration changes | [supabase-postgres-best-practices](../skills/supabase-postgres-best-practices/SKILL.md) |
| Create or refresh README | [create-readme](../skills/create-readme/SKILL.md) |
| Create a requested system or workflow diagram | [archify](../skills/archify/SKILL.md) |
| Visualize a requested branch diff or pull request | [archify-pr](../skills/archify-pr/SKILL.md) |

Save long plans under `tasks/plans/<task>/`, not the planning skill's default
`tasks/plan.md`.

See [toolkit sources and verification](../toolkit.md) for licenses, snapshots,
prerequisites, and update procedure. If a required tool is unavailable, report it
and use a documented fallback where possible; do not silently install tools or
change global configuration. File/link checks do not prove automatic skill
discovery or selection in a fresh session.

## Diagrams

Trace diagrams to the relevant source and distinguish the public synthetic
screener from the private intraday pilot. Use aggregate pilot results in
shareable diagrams. Publishing a diagram to a PR requires the user's
authorization. See the [private intraday pilot plan](../../tasks/intraday-pilot-plan.md).
