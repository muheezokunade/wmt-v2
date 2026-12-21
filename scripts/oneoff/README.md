# One-off SQL on production

Run with `go-live` step `oneoff` after review and merge. Run logs are public:

- `name.sql` prints counts only; go-live refuses one that mentions a name, email or phone column.
- `name.private.sql` may list members; go-live encrypts its whole output to `ops/oneoff-recipient.pem` (the Reviewer holds the key).

Delete a one-off once it has done its job.
