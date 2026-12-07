# Safari Userscripts

A small collection of lightweight userscripts that fix real, everyday annoyances in Safari on iPhone, iPad and Mac. No accounts, no servers, no tracking — every script runs entirely on your device and can be read top to bottom in a few minutes.

فارسی: [README.fa.md](README.fa.md)

## The scripts

### 1. Persian RTL Fixer — `persian-rtl-fixer.user.js`
Many websites render every text block left-to-right, so Persian and Arabic comments and paragraphs (on GitHub, Reddit, Notion, forums, …) appear left-aligned with punctuation on the wrong side. This script detects blocks whose text is predominantly Arabic-script and switches them to `dir="rtl"` with right alignment. It only changes attributes — never the page structure — so live editors keep working, and it never touches code blocks.

*Honest limits: the detection is a conservative heuristic. A block needs at least 4 Arabic-script letters and more Arabic-script than Latin letters to be flipped, so short or heavily mixed snippets may be left alone on purpose.*

### 2. Force Picture-in-Picture — `force-pip.user.js`
Some sites lock their videos with the `disablepictureinpicture` attribute. This script removes that attribute (and keeps removing it if the site re-adds it) and puts a small PiP button on every video.

*Honest limits: **Picture-in-Picture always needs your tap** — browsers do not allow scripts to start it automatically. **DRM-protected streams (e.g. Netflix) cannot be put in PiP by any script.** On iPhone, if standard PiP is unavailable, the button falls back to the native fullscreen player.*

### 3. Kill "Open in App" Banners — `kill-open-in-app.user.js`
Removes the "Open in App / Continue in the app" bars that websites pin to the top of the screen, using a class-name CSS layer plus a careful shape-based sweep (fixed/sticky, short, top-pinned, app-pitch text, store link or close button). Normal headers, navigation and tall promos are deliberately left alone.

*Honest limits: **Apple's own Smart App Banner** — the one a site requests with a `<meta name="apple-itunes-app">` tag — **is drawn by Safari itself, not by the page, so no script can remove it.** Everything the page builds itself, which is most of the annoying ones, is covered.*

### 4. Persian Phishing Guard — `persian-phishing-guard.user.js`
A Persian-language warning system against fake Iranian banking and payment pages. It carries a built-in table of official domains (the Shaparak payment network, major banks, MCI, Irancell, Digikala, Snapp, …) and warns when it sees: a card form outside the official Shaparak network, a brand name inside a look-alike or stuffed domain (`bankmellat.ir.evil.com`), a domain 1–2 typos away from an official one, a punycode address on banking content, a login/card form that submits to another origin or runs over plain HTTP, or a brand name in the title of an unrelated site. Red warnings also ask for an explicit confirmation tap before a card/password form may submit.

*Honest limits: **it warns — it cannot guarantee. A page with no warning is NOT proven safe; it only means none of these specific traps matched. The official-domain list can age; corrections ship through the same automatic update link as the script itself. Always check the address bar before entering card details.***

### 5. Image Converter — `image-converter.user.js`
A floating button on any page opens a converter panel (its interface is in Persian): pick photos — including iPhone HEIC/HEIF files — and convert them to JPEG, PNG or WebP with a quality setting and a maximum size, then download the results. Everything is processed on-device; nothing is uploaded anywhere.

*Honest limits: **HEIC decoding works because Safari/iOS decodes HEIC natively at OS level — the same script in a browser without HEIC support (like desktop Chrome) cannot open HEIC files.** **Very large photos are downscaled to iOS canvas limits (max 4096 px per side, ~16 MP total).** **EXIF and other metadata are stripped during conversion** (a privacy plus), **and Live Photos are converted as still images only.***

### 6. Minimal Book Reader — `minimal-book-reader.user.js`
A beautiful, minimal reader for EPUB and TXT files (its interface is in Persian). A floating book button opens your private bookshelf: pick a book and it is parsed entirely on-device by a built-in, dependency-free ZIP/EPUB engine — paper, light and dark themes, adjustable type size, a chapter list, true RTL layout for Persian/Arabic books, and your reading position is remembered per book, so reopening a book continues where you left off. Books you choose to keep are stored in a small library inside the Userscripts app's own storage (the book bytes are split into chunks), so the shelf is there on any site, ready to reopen.

*Honest limits: **library books live in the Userscripts app's storage on this device only — they are not in iCloud and do not sync between devices, and removing the app or its data removes the library.** **Caps are enforced: at most 10 MB per book and about 40 MB for the whole library, so image-heavy EPUBs may not fit.** A book that does not fit still opens and reads for the session; it just is not stored. **The original file in the Files app is never touched either way.** **The book's own styling is replaced by the reader's typography by design**, and DEFLATE-compressed EPUBs need a modern Safari with DecompressionStream (Safari 16.4+); STORE-only EPUBs work without it.*

## Installation & setup (iPhone / iPad / Mac)

You only do steps 1–3 once. Each script then takes under a minute to add.

1. **Install the free "Userscripts" app** by Justin Wasack from the App Store.
2. **Enable it in Safari's settings:** open the Settings app → **Safari** → **Extensions** → **Userscripts** → turn it **on**, and allow it access to **all websites** (otherwise scripts cannot run on the pages you visit).
3. **Open the Userscripts app once.** It shows you the folder where scripts live (in the Files app, usually under *Userscripts*). Remember this folder — you will only need it for the alternative install method below.
4. **Add each script** (recommended way — tap the link in Safari on your device, then confirm the install prompt in the Userscripts app):
   - [Persian RTL Fixer](https://raw.githubusercontent.com/kalameh/safari-userscripts/main/scripts/persian-rtl-fixer.user.js)
   - [Force Picture-in-Picture](https://raw.githubusercontent.com/kalameh/safari-userscripts/main/scripts/force-pip.user.js)
   - [Kill "Open in App" Banners](https://raw.githubusercontent.com/kalameh/safari-userscripts/main/scripts/kill-open-in-app.user.js)
   - [Persian Phishing Guard](https://raw.githubusercontent.com/kalameh/safari-userscripts/main/scripts/persian-phishing-guard.user.js)
   - [Image Converter](https://raw.githubusercontent.com/kalameh/safari-userscripts/main/scripts/image-converter.user.js)
   - [Minimal Book Reader](https://raw.githubusercontent.com/kalameh/safari-userscripts/main/scripts/minimal-book-reader.user.js)

   *Alternative:* download the `.user.js` file, then move it into the Userscripts folder (step 3) with the Files app. The app picks it up automatically.
5. **Verify it works:** open a GitHub issue with a Persian comment and watch it become right-aligned; open any video page and look for the small PiP button in the video's top-right corner; tap the image icon at the bottom-left of any page to open the converter; tap the book icon at the bottom-right of any page to open your bookshelf.
6. **Updates are automatic.** Each script points its `@updateURL` at this repository, so the Userscripts app fetches new versions by itself — including updates to the Phishing Guard's official-domain list.

## From a computer

The same `.user.js` files also work in desktop userscript managers such as **Tampermonkey** or **Violentmonkey** (Chrome, Firefox, Edge, desktop Safari): install the manager, open a script's link above, and confirm. Note the Image Converter's HEIC support only exists where the operating system/browser can decode HEIC — in practice, Safari on Apple devices. The Book Reader's library uses the manager's standard GM storage, so it works in those managers too; without GM storage it still reads for the session, with positions kept in localStorage.

## License

MIT © Kalameh — see [LICENSE](LICENSE).
