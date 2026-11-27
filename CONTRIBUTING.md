# Contributing

## Workflow

1. Start from an issue or acceptance criterion.
2. Keep changes small enough to review in one sitting.
3. Add or update tests when behavior changes.
4. Run npm run check before opening a pull request.
5. Explain tradeoffs and follow-up work in the pull-request description.

## Commit style

Use imperative, scoped messages, for example:

- docs: define checkout invariants
- feat(api): add idempotent checkout
- test(api): cover timeout replay
- fix(web): preserve selected order after refresh

Do not rewrite history to manufacture activity. One coherent commit is better than
many mechanical commits.

## Definition of done

- Acceptance criteria pass.
- Failure behavior is explicit.
- Tests cover meaningful boundary cases.
- Documentation reflects architectural changes.
- No credentials or generated output are committed.

