# Sonique

[![CI](https://github.com/Bean0-0/sonique/actions/workflows/ci.yml/badge.svg)](https://github.com/Bean0-0/sonique/actions/workflows/ci.yml)

Start with one song, a mood, or a playlist you already love. Sonique suggests tracks from Liked Songs and recent plays, then lets you review the mix and save versions as it evolves. Turn on [local learning](#personalize-suggestions) to favor recent favorites, recognize artists you play together and downrank songs you often skip.

Sonique runs inside Spotify Desktop with [Spicetify](https://spicetify.app/docs/getting-started/). The extension includes a small local AI classifier and needs no API key or external service.

<picture>
  <source media="(prefers-color-scheme: light)" srcset="docs/screenshots/changes-light.png">
  <img src="docs/screenshots/changes-dark.png" alt="Sonique highlights two added songs and one moved song in the playlist. The comparison bar also shows two removals.">
</picture>

*Screenshots use a sample library and simulated playback. Sonique follows your Spicetify theme.*

## Install from Spicetify Marketplace

In Spotify Desktop, open [Marketplace](https://github.com/spicetify/marketplace) → **Extensions**, search for **Sonique** and click **Install**. Reload Spotify when prompted. Open any playlist and look for **Changes** and **Suggestions** above the track list.

Use one installation method at a time. If you installed Sonique manually, you can keep using it. To switch to Marketplace, first run `spicetify config extensions sonique.js-` and then `spicetify apply`. Your local snapshots stay in Spotify.

## Manual install on macOS

With Spotify Desktop and Spicetify already set up, open Terminal and run

```sh
git clone https://github.com/Bean0-0/sonique.git
cd sonique
bash install.sh
```

Quit and reopen Spotify. Right-click a track and choose **Build with Sonique**. To update, run `git pull --ff-only` and `bash install.sh` from the same folder.

The installer backs up your Spicetify configuration, copies the bundled extension and runs [Spicetify's extension setup](https://spicetify.app/docs/customization/extensions). It disables an earlier Crate installation when recognized. Existing snapshots stay on the device where you made them. Cloning the code does not sync listening data or history.

[Windows installation](#installation-and-maintenance-on-windows) · [On a playlist](#on-a-playlist) · [Make a mix](#make-a-mix) · [Playlist history](#playlist-history) · [Git export](#export-real-git-commits)

## On a playlist

Open a playlist in Spotify Desktop. Two buttons appear above its track list.

- **Changes** compares the current playlist with a saved version. If this is your first visit, choose **Save version** to start tracking. Added and moved songs are highlighted in place. Click a count to see the full list, including removed songs and any duplicates Sonique couldn’t identify in the visible rows. Choose **Refresh** after editing the playlist.
- **Suggestions** shows matches from Liked Songs and recent plays, excluding tracks already on the playlist. Enter a mood or artist to narrow the list. Choose **Add** and then **Confirm add** to append one track. Sonique saves a checkpoint before and after the change.

<picture>
  <source media="(prefers-color-scheme: light)" srcset="docs/screenshots/suggestions-light.png">
  <img src="docs/screenshots/suggestions-dark.png" alt="Inline suggestions for a late night drive. A pause icon marks the active preview, and each song has its own Add button.">
</picture>

**Click a song’s cover to preview it** in Suggestions or the builder. Spotify switches to that song on your active device and pauses after 30 seconds. Click the cover again to pause sooner. Your playlist and selections stay the same. Spotify won’t automatically resume the previous song.

Click the active button again to collapse it. **Version history** and **Open builder** open the full tools. If a Spotify layout doesn’t show the inline buttons, use the top bar or right-click menu.

## Personalize suggestions

Open **Suggestions → Personalize** on a playlist or choose **Personalize** beside **Source** in the builder. Choose **Enable local learning** to start. This is off by default and works without Last.fm, a file or an API key.

- Spotify’s **Recent plays** gives songs an initial boost. Sonique also favors replays and songs heard in the past seven days.
- Sonique counts a play after 30 seconds of observed playback or half the song, whichever comes first. Pauses, seeking ahead and Sonique previews don’t add listening time.
- Switching tracks within the first 15 seconds can count as a skip if Sonique heard at least two seconds from the start of a song longer than 30 seconds. A song drops in rank after two such skips.
- If two artists play consecutively within 30 minutes at least twice, one can surface as a suggestion for the other. Your filters still apply.

Sonique learns while Spotify Desktop is running and uses the updated ranking the next time you request suggestions. It keeps the latest 1,000 plays and skips in Spotify’s IndexedDB on this device, separated by Spotify account. Records include track IDs, times and the primary artist for plays. **Personalize → Stop and delete activity** turns tracking off and clears these records. Playlist versions and Last.fm imports stay intact.

### Optional Last.fm import

Open **Personalize → Last.fm import**. Choose a file up to 32 MB or paste your listening history, then select **Import history**.

Use one row per play (scrobble). A CSV needs `Artist` and `Track` columns. Add `Date` to use listening order. For example, here are two plays from a sample library.

```csv
Artist,Track,Date
Mira Lane,Westbound,2026-09-12T21:42:00Z
Iris Vale,Blue Hour,2026-09-12T21:46:00Z
```

Comma and semicolon exports work, including Last.fm Stats CSV with album columns. Dates can be ISO timestamps or Unix seconds or milliseconds. Sonique also reads Last.fm `recenttracks.track` JSON and arrays of scrobbles with `artist`, `track` and optional `date` fields.

- Repeated plays give a song a boost. Frequent artists get a smaller boost. Your source, category and clean filters still apply.
- When two artists play back-to-back within 30 minutes at least twice, Sonique can suggest one based on the other in your seed or playlist. Look for **Last.fm · Played together** or a play count beside a match.
- Imports are local and manual. Sonique keeps track and artist play counts and repeated artist pair counts in Spotify’s IndexedDB for your account. It discards the original rows and dates. It never signs in to Last.fm or sends your library there.
- Open **Personalize → Last.fm import** again to replace or remove the import. Replacing uses only the new file, so importing the same history twice won’t double your counts. Removing it leaves playlist versions intact.

## Themes

Sonique follows Spicetify’s colors and Spotify’s font. When a theme changes its CSS variables, the open dialog updates without resetting your selections. Themes that style individual Spotify components can also target Sonique through CSS parts.

For example, use `#sonique-extension::part(track):hover { background: var(--spice-highlight); }` in your theme CSS. Available parts are `dialog`, `header`, `sidebar`, `content`, `track`, `version`, `footer` and `primary`.

## Make a mix

<picture>
  <source media="(prefers-color-scheme: light)" srcset="docs/screenshots/builder-light.png">
  <img src="docs/screenshots/builder-dark.png" alt="The builder groups six songs by category. Blue Hour is playing and five tracks are selected for After Hours.">
</picture>

1. Right-click a track and choose **Build with Sonique**, or click the branch icon in the top bar and choose **Use current song**. The profile menu also has a **Sonique** entry.
2. Pick an existing editable playlist or name a new one. Opening Sonique on a playlist page selects that playlist. Right-clicking a song starts with a new playlist.
3. Pick **Liked Songs**, **Recent plays**, or **Both**. Try “10 songs for a late night drive”, “clean gym songs”, “unwind” or an artist name. Use a category for a narrower selection.
4. Group by category, artist or source. Select or clear a whole group, or toggle individual songs. Changing a filter or prompt rebuilds the selection. Grouping changes the display only. Sonique saves the seed first if selected, then suggestions in ranked order.
5. Choose **Review** and confirm. Existing playlists only receive additions. Sonique skips songs already present, checks for changes before appending and verifies the resulting order. Spotify controls the visibility of new playlists. If saving fails, check the destination before retrying because Spotify may have accepted part of the update.

### How matching works

A small local nearest-neighbor classifier compares your prompt to hand-written English examples using word and character features. It recognizes 11 broad moods and activities. Keywords still work for names, titles and categories. The classifier sees only your prompt. Spotify's [developer policy](https://developer.spotify.com/policy) restricts ingesting Spotify content into AI models.

Separate matching rules check the available Spotify metadata and Liked Songs filters, shared artists and related artists. A song outside Liked Songs can inherit suggested categories from its artist and related artists in your likes. Local listening and optional Last.fm counts affect these rankings separately from the prompt classifier. The extension does not analyze audio or look for new songs outside your sources, except for the seed you explicitly choose. It uses up to 5,000 likes, available recent plays and up to 30 suggestions by default. Ask for up to 99 tracks in your prompt. A selected seed can be included even when it isn't in the chosen source.

## Playlist history

Right-click a playlist and choose **Sonique · playlist history**. Opening a playlist in History starts tracking it. Sonique also saves versions when it creates or updates a playlist. History begins with the first snapshot. Older edits cannot be recovered retroactively.

<picture>
  <source media="(prefers-color-scheme: light)" srcset="docs/screenshots/history-light.png">
  <img src="docs/screenshots/history-dark.png" alt="Sonique compares two versions of After Hours and lists the songs added, removed and moved.">
</picture>

- **Auto snapshots** checks tracked playlists every two minutes while Spotify is running. Intermediate edits between checks can be missed. Turn this off per playlist to pause background tracking.
- **Save current version** records a checkpoint with your message, even when the songs haven't changed.
- Select a version to see its changes relative to the previous or latest saved version. **Songs** shows the saved order, including duplicates.
- **Restore as copy** creates a separate playlist and leaves the source untouched. Local files and unsupported item types prevent restoring that version. History preserves names, artists, URIs and order. Cover images, descriptions, collaborators and original date-added values are outside the snapshot.

History uses Spotify's IndexedDB on this computer, separated by Spotify account. Clearing desktop app data can remove it. Keep an export for anything important.

### Export real Git commits

Choose **Copy Git history** in History. This places the selected playlist's snapshot data on your clipboard, including song names and URIs. With Node.js and Git installed, run the following in Terminal on macOS or PowerShell on Windows from this project folder.

```sh
node ./export-git.mjs
```

The script prints the path of a fresh local repository. Each snapshot becomes one commit with its original timestamp and message. Open that folder to use `git log --oneline` or `git diff HEAD~1 HEAD` after the second commit. The file `tracks.jsonl` has one ordered entry per line. Nothing gets pushed. Each export creates a new folder. For a saved JSON export, use `node ./export-git.mjs ./history.json`. The exporter requires a new destination directory and never updates an existing repository.

## Installation and maintenance on Windows

The bundled `sonique.js` is ready to use. To install on another machine with Spicetify configured, run these commands from this folder.

```powershell
Copy-Item -LiteralPath .\sonique.js -Destination "$env:APPDATA\spicetify\Extensions\sonique.js"
spicetify config extensions sonique.js
spicetify apply
```

If Spotify updates and stops loading Spicetify, close Spotify and run `spicetify backup apply` on the updated stock client. The [Spicetify Platform APIs](https://spicetify.app/docs/development/api-wrapper/methods/platform) vary across desktop versions. The live read checks used Spicetify 2.46.7 with Spotify for Windows 1.3.14.3042.

To disable Sonique, run `spicetify config extensions sonique.js-` then `spicetify apply`. This leaves local snapshots in place.

## Development

Use Node.js 24 and Git. GitHub Actions checks pull requests and pushes to `main`. To run the same checks locally with Bash, start in the repository root.

```sh
npm ci
npm run format:check
npm test
npm run build
git diff --exit-code HEAD -- sonique.js
bash test/installer.sh
```

If the build changes `sonique.js`, commit it with your source changes. The tests use simulated Spotify writes, a temporary Git repository and a mock Spicetify installation.

To try a local build, copy the updated bundle into the Extensions folder and run `spicetify -e refresh`.
