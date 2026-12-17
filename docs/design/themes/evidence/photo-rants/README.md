# G-01: photo Rants

Plain, Dawn and Dusk side by side. Every picture is drawn by the preview; there are no real photos.

| State | Picture |
| --- | --- |
| Two photos, long caption | [390](390-two.jpg), [820](820-two.jpg), [1440](1440-two.jpg) |
| After a swipe, caption open | [390](390-swiped-open.jpg) |
| Fourth photo, reached with the arrow keys | [390](390-four-keys.jpg) |
| Loading | [390](390-loading.jpg) |
| Couldn't be opened | [390](390-error.jpg) |
| A reported post in the moderation queue | [390](390-moderation.jpg) |

Preview: `/dev/community/photos`, with `?state=loading`, `?state=error` or `?state=moderation`. To rerun the check, start the app with
`VITE_LOOKS=true` on port 5173, then run `node scripts/looks/photo-rants.mjs`.
