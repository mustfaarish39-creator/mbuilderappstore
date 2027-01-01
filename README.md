# M APP BUILDER STORE

Official zero-cost app store built by **M NETWORKS GLOBAL-M APP PRODUCTIONS**. Hosted on **GitHub Pages** with direct binary downloads on **GitHub Releases**.

**Live Store:** https://mustfaarish39-creator.github.io/mbuilderappstore/

## Features
- Google Play Store–inspired responsive UI (Light & Dark themes + mobile bottom navigation)
- Instant search (`/`), category filter chips, Featured carousel, and ranked Top Free list
- Live download counts synced automatically from the public GitHub Releases API
- App detail modal with screenshots lightbox, version changelog, platform switcher, SHA-256 checksum copy, and shareable deep links (`#app/<id>`)
- Installable Progressive Web App (`manifest.json`)
- **Zero operating cost** — public read/download for everyone, strictly owner-only editing via GitHub & Antigravity (`mustfaarish39-creator`)

## Publish an App (Owner Only)
From Antigravity while working on any project, just ask:

> **"Publish this app to M APP BUILDER STORE"**

Or run [`scripts/publish_app.py`](scripts/publish_app.py) directly:

```bash
python3 scripts/publish_app.py \
  --name "My Awesome App" \
  --tagline "Fast, simple utility app." \
  --description "Full description of what this app does." \
  --category "Tools" \
  --version "1.0.0" \
  --file /path/to/my-app.apk \
  --icon /path/to/icon.png \
  --whats-new "Initial release." \
  --featured
```

### Publish a Web App
```bash
python3 scripts/publish_app.py \
  --name "My Web App" \
  --tagline "Works instantly in any browser." \
  --category "Web Apps" \
  --version "1.0.0" \
  --web-url "https://example.com"
```

### Remove an App Listing
```bash
python3 scripts/publish_app.py --id my-awesome-app --remove
```

## Project Structure
```text
index.html              # Storefront markup & modals
styles.css              # Play Store–style Material 3 theme (light/dark)
app.js                  # Search, filters, GitHub Releases sync, detail drawer
manifest.json           # PWA manifest
data/apps.json          # App catalog manifest
assets/                 # Store branding & published app icons/screenshots
scripts/publish_app.py  # Automated release uploader & catalog updater
```

## License
Boost Software License 1.0 — see [LICENSE](LICENSE).
