# Steam Family → GeForce NOW

GeForce NOW's Steam sync only sees games you own yourself. Games shared with
you through **Steam Families** never show up, so you have to find and
"Mark as owned" each one by hand.

This userscript does that for you: it reads your whole Steam Family library
and adds every game that's on GeForce NOW to your GFN library in one go.

## Install

1. Install the [Tampermonkey](https://www.tampermonkey.net/) browser extension
   (Chrome, Edge or Firefox).
   - Chrome / Edge: open `chrome://extensions` (or `edge://extensions`) →
     Tampermonkey → **Details** → turn on **Allow user scripts**. On older
     versions, turn on **Developer mode** instead.
2. Click **[steam-family-to-gfn.user.js](https://github.com/klmix/steam-family-gfn/raw/main/steam-family-to-gfn.user.js)**
   and Tampermonkey offers to install it.

## Use

1. Open **https://store.steampowered.com** in your browser (not the Steam app)
   while signed in. A panel appears in the bottom-right corner → click
   **Read family library**.
   - Games you own yourself are skipped by default, since GFN's normal Steam
     sync already handles them. Tick *Also include games I own myself* if
     your sync doesn't work (for example, if your profile is private).
2. Open **https://play.geforcenow.com** and sign in. The panel turns green
   ("Signed-in GFN session detected"). If it stays yellow, reload the page.
3. Click **Dry run** to see what would be added. Nothing is changed.
4. Click **Add all to library**, then reload GeForce NOW.

Run it again whenever your family buys new games. It remembers what's done
and only checks the rest. **Export report** downloads the result for every game.

## How it works

- **Steam:** uses the store's own web token to call
  `IFamilyGroupsService/GetFamilyGroupForUser` and
  `IFamilyGroupsService/GetSharedLibraryApps`. Excluded titles, free games and
  non-games are skipped.
- **GeForce NOW:** picks up your session from the GFN web app's own requests,
  then for each game:
  1. searches the GFN catalog by name,
  2. confirms the match by the Steam appid in the game's store link (falling back
     to an exact title match),
  3. sends the same `AddOwnedVariant` request that GFN's **Mark as owned** button
     sends, for the Steam version.

  If GFN starts throttling requests, the script waits, retries and slows down
  on its own.

Your tokens stay in your browser. The script only talks to Steam and NVIDIA.

## Notes

- This uses unofficial, undocumented APIs from Valve and NVIDIA, which can
  change at any time. GFN's query IDs are read from the live GFN web app on each
  run to soften this.
- Having a game in your GFN library doesn't change Steam's sharing rules. If
  the owner is playing it, you can't, and some publishers block family sharing
  entirely.
- If a game is reported as "not on GeForce NOW" but you can find it on GFN,
  its name on GFN differs too much from the Steam name. Add that one by hand,
  or open an issue.

Not affiliated with Valve or NVIDIA.

## License

MIT
