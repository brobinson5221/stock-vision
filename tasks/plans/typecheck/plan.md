# Item 31: type checking and coverage in CI, advisory first

1. Add `ty` (MIT) and `pytest-cov` (MIT, with Apache-2.0 `coverage`) to the dev
   group. `uv.lock` pins them; `uv sync --locked` gives Claude, Codex, and CI the
   same versions.
2. Configure in `pyproject.toml`: skip the vendored Archify sources, resolve the
   scripts that tests import by name, measure `src/` and `scripts/`, and count
   scripts run in a child process.
3. CI `lint` job: a `ty check --exit-zero` step, and a second, non-blocking
   test run that reports coverage in the log and the run summary.
4. Document both commands in `AGENTS.md` and `README.md`.

Edge cases:

- Type errors never fail CI. A crash or bad `ty` configuration still does, so a
  broken check cannot pass silently.
- No coverage threshold.
- The gating test step stays uninstrumented. Coverage runs in its own
  `continue-on-error` step, at the cost of a second test run (Codex plan review,
  medium).

Acceptance: CI is green with the existing diagnostics listed, and the run
summary shows the coverage table. Out of scope: fixing the existing type errors
and making either check blocking.
