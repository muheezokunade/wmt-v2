# Which build to test on

**Test links always come from a pull request preview or `staging-test`, never from a main deploy hash.**

Why: `deploy.yml` builds pull requests against **staging**, but every push to main builds against **production** (`hnrqxljywcecfucvtyrh`), which isn't set up for members until launch (B-15). A `https://<hash>.wmt-v2.pages.dev` link from a main deploy signs in to production. On 6 Dec that sent a tester Supabase's default email and a broken Google sign-in (#27, corrected 12 Dec).

How to tell: every build that isn't production shows a small **Staging** badge beside the screen title and on the sign-in page. No badge means production, so don't test there.

Where to get a link:
- A pull request's preview: the `wmt-pages-preview` comment on the PR (branch alias and "This commit" link).
- `staging-test` (#38): kept at the latest main, built against staging.
