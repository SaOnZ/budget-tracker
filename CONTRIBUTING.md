# Contributing & Git Workflow

This repository uses a branch-and-PR workflow to keep `main` clean, tested, and easy to follow in Git clients (like Fork).

## Branching Rules
- **Never commit directly to `main`.**
- Always create a new branch from the latest `main`:
  - `feat/<short-name>` — new features
  - `fix/<short-name>` — bug fixes
  - `chore/<short-name>` — tooling, CI, dependencies, maintenance
  - `docs/<short-name>` — documentation updates

```bash
git checkout main && git pull --ff-only origin main
git checkout -b feat/my-change
```

## Commit Messages
Use [Conventional Commits](https://www.conventionalcommits.org/):
- `feat:` — user-facing feature
- `fix:` — bug fix
- `chore:` — maintenance / CI / config
- `docs:` — documentation only
- `refactor:` — code restructuring without behavior change
- `test:` — adding or updating tests

## Pull Request & Merge Flow
1. Push your branch: `git push -u origin <branch-name>`
2. Open a Pull Request targeting `main` and complete the checklist.
3. Wait for the **`build-and-test`** GitHub Actions check to pass.
4. Merge using a **merge commit** (`gh pr merge --merge --delete-branch`) so branch history remains clearly visible in Git flow graphs.
5. Delete the merged branch locally and remotely, then update `main`:
   ```bash
   git checkout main && git pull --ff-only origin main
   ```

## Security Rules
- **Never commit** `.dev.vars`, `.env*`, `*.pem`, `*.key`, or `.local-shortcuts/`.
- Use `.dev.vars.example` as the template for local development.
- GitHub Secret Scanning Push Protection and the CI secret leak guard both run automatically — never bypass them.
