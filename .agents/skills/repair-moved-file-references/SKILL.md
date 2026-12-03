---
name: repair-moved-file-references
description: Detect renamed or moved files and repair affected imports, runtime paths, configuration, tests, scripts, and documentation links. Use after file moves or when broken references may be caused by a rename. Supports read-only audits when requested.
---

# Repair moved file references

Restore references affected by file or directory moves while preserving the intended program behavior and the user's current changes. Work within the requested repository or paths. A request to check or audit produces findings unless repairs are also authorized. A request to fix authorizes targeted reference updates.

## Establish the move

Read applicable repository instructions and inspect the working tree before editing. Use available Git evidence, such as staged and unstaged rename-aware diffs, deleted and untracked files, and recent relevant commits. Compare the requested base when supplied. Include committed moves when the working tree is clean.

Build an old-path to new-path mapping supported by history, contents, symbols, and neighboring files. Git rename detection is a clue, not proof. Files with identical basenames may serve different purposes. A missing file may have been intentionally removed rather than moved. If evidence leaves multiple plausible destinations, repair independent confirmed mappings and ask about the unresolved mapping. With no history, report the evidence used and the limits of move detection.

## Trace affected references

Start with `rg --files` and fixed-string searches for old paths, filenames, directory names, and module names. Search the relevant source, tests, fixtures, package exports, build and CI configuration, command scripts, documentation, and agent instructions. Include relevant hidden or ignored configuration explicitly when normal search excludes it. Avoid dependency caches and vendored or generated output unless the repository maintains those files as deliverables.

Inspect both references pointing to the moved file and relative references inside the moved file. Directory moves can change relative imports, asset paths, Markdown links, includes, and command working directories even when filenames stay the same. Follow changed exports or entry points to their callers.

Resolve every candidate using its actual base: importing module, document location, repository root, package root, build configuration, runtime working directory, or configured alias. Account for platform separators, case sensitivity, URL encoding, and Markdown fragments where applicable. Runtime-relative paths in notebooks and scripts can depend on how users launch them.

Classify matches before editing. Historical examples, migration notes, external URLs, user-configured locations, and intentionally supported legacy paths may correctly retain an old name. Dynamic paths, globs, and module-resolution rules need semantic inspection beyond literal search. Maintain a concise account of confirmed mappings and affected consumers.

## Repair confirmed consumers

Update each confirmed reference in its native syntax and preserve existing project conventions. Prefer the smallest complete repair through normal entry points. Keep the requested new layout. Add compatibility shims only when existing public callers require them and the task authorizes that compatibility behavior.

Use targeted edits rather than repository-wide string replacement. Preserve unrelated changes. For notebooks, preserve outputs, execution counts, metadata, and IDs unless those fields specifically require an authorized change. Update maintained generators or source configuration when generated references need rebuilding. Avoid modifying external services, committing, or publishing unless authorized.

## Verify the repair

Search again for each old path and module spelling. Account for remaining matches as intentional, unresolved, or outside scope. Check that updated local links resolve from their document locations, including fragments when supported by the documentation tooling.

Run the repository's relevant import, build, test, documentation, or CLI checks through affected entry points. Select checks based on the consumers actually changed. For runtime paths, exercise the supported launch location. Check case-only renames with the target platform in mind. Use a focused regression test when an existing check would miss a concrete recurring failure.

Review the final diff for unintended edits and preserve any unrelated work. Finish when confirmed consumers have been repaired and appropriate checks pass, or explicitly report the remaining blocker and the affected behavior. Successful text search or path existence alone does not establish that the program works.

Report the move mappings, repaired references, validation performed, and any unresolved or unverified behavior. Distinguish verified execution from static inspection. Never promise that all possible dynamic references have been discovered.
