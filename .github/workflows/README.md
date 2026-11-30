# Workflows waiting to be switched on

`ci.yml` and `deploy.yml` belong in `.github/workflows/`. They are parked here because the GitHub token used to open this pull request has no `workflow` scope, and GitHub refuses pushes that add workflow files without it.

To switch them on, run once on the machine that pushes:

```bash
gh auth refresh -h github.com -s workflow
```

then move both files to `.github/workflows/` in a pull request.
