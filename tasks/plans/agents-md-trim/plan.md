# Shorter AGENTS.md

`AGENTS.md` was within 1 KB of the 32,768 bytes Codex reads from project
instructions. The owner approved keeping only what every session needs there and
moving the rest, word for word, into linked files (December 14).

## Where each rule went

Line numbers are from `AGENTS.md` at commit `04ea26d`. Two lines that merged
later, in PR #156, are in the Code Review Rules and the records rules.

| Old section (lines) | Now in |
| --- | --- |
| Code Review Rules (1-56) | `AGENTS.md`, unchanged |
| Shared agent setup (58-93), project MCP servers (408-414) | `.agents/instructions/agent-setup.instructions.md` |
| Working with another agent (95-166), reviewer evidence (385-401) | `.agents/instructions/collaboration.instructions.md` |
| Plans and records (168-200, 205-207), where plans live (209-218) | `.agents/instructions/records.instructions.md` |
| S&P 500 names (201-203) | `.agents/instructions/private-collector.instructions.md` |
| Area rules (220-226) | `AGENTS.md`, "Read before you start" table |
| Setup, validation, secrets, failure coverage (228-292, 341-344, 349-357, 365-374) | `.agents/instructions/tooling-and-validation.instructions.md` |
| Commits and pull requests (294-339, 346-347, 359-363) | `.agents/instructions/pull-requests.instructions.md` |
| Review routing (376-383, table) | `AGENTS.md` |
| Current documentation (403-407, 416-424) | `AGENTS.md`; workflow in `.agents/instructions/context7.instructions.md` |
| Repository-local guidance, diagrams (426-488) | `.agents/instructions/guidance-index.instructions.md` |

## Trial (December 14)

Fresh Claude Code and Codex sessions dry-ran four tasks (claim, commit, open a
PR, record a deploy) and one quick question, on the old and new files, once each.
The new version's runs opened the moved files they needed, and a keyword check of
their answers found no missed rule. Total input tokens were about 2.05 million
before and 1.92 million after on the four tasks; the quick question was 81k to
66k in Claude Code and 185k to 123k in Codex. One run each, so treat the numbers
as rough. The Claude Code runs had `AGENTS.md` appended to the system prompt,
because the scratch copies were not trusted folders.

## Not done

A later PR merged repeated rules and dropped stale lines. A size test is still a
follow-up.
