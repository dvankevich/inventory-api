# inventory-api

## Agent skills

### Issue tracker

Issues are tracked in GitHub Issues (dvankevich/inventory-api) via the `gh` CLI. See `docs/agents/issue-tracker.md`.

### Triage labels

Default vocabulary: `needs-triage`, `needs-info`, `ready-for-agent`, `ready-for-human`, `wontfix`. See `docs/agents/triage-labels.md`.

### Domain docs

Single-context: `GLOSSARY.md` and `docs/adr/` at the repo root. See `docs/agents/domain.md`.

## Ticket workflow

- After implementing a ticket, stop: the ticket waits for my review. Do not commit, push, or mark it done yet.
- Mark a ticket done only after I say the review passed. Then, in this order:
  1. Commit all of the ticket's uncommitted changes.
  2. For GitHub Issues: push the commits, then close the issue.
- Commit messages: English, Conventional Commits (`feat:`, `fix:`, `docs:`, ...).
- Reference the ticket in each of its commits:
  - local tickets: the ticket number and name, e.g. `01-register`;
  - GitHub Issues: the issue number, e.g. `#12`.
