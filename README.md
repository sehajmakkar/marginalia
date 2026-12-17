# <img src="marginalia/icons/48.png" width="28" alt=""> Marginalia

A Chrome extension for people who read with a pen. Highlight, add notes, draw, and darken any article. Everything is still there when you come back to the page.

![An article with yellow and green highlights, a note showing on hover, a hand-drawn red box around a paragraph and a blue arrow pointing at it](docs/images/hero.png)

## What it does

**Highlight and take notes.** Select text and pick a colour, or add a note. A dot marks highlights that have one, and the note appears when you hover.

| Select | Write | Hover |
|---|---|---|
| ![Colour bar above selected text](docs/images/select.png) | ![Note editor under a highlight](docs/images/note-edit.png) | ![Note shown on hover](docs/images/note-hover.png) |

**Draw on the page.** Pencil, see-through marker, boxes, ellipses, arrows and lines, with a slightly hand-drawn look. Shapes can be moved, resized and recoloured later.

![A selected arrow with handles at both ends and its colour options](docs/images/shapes.png)

**Point with a laser.** Hold the mouse button for a longer glowing trail. It fades by itself and is never saved.

![A red laser trail looping around a sentence](docs/images/laser.png)

**Read in the dark.** Dark mode for sites that don't have one, remembered per site. Pages that are already dark are left alone.

![The same article in dark mode, with the marks adjusted to match](docs/images/dark.png)

**See it all in one list.** Jump to any highlight, or copy all your highlights and notes as Markdown.

![The list of highlights and notes on the page](docs/images/list.png)

## Install

Marginalia isn't in the Chrome Web Store, so you load it from this folder.

1. Clone this repository, or download and unzip it, somewhere permanent. Chrome runs the extension from that folder.
2. Open `chrome://extensions` and turn on **Developer mode**.
3. Click **Load unpacked** and choose the `marginalia` folder inside the repository.
4. Pin Marginalia from the puzzle-piece menu, and reload any tabs that were already open.

After pulling an update, click the reload arrow on Marginalia in `chrome://extensions`, then refresh your tabs.

## Use

Selecting text works straight away on any page. Click the toolbar icon for everything else.

| Shortcut | Action |
|---|---|
| `Alt+Shift+M` | Show or hide the tools |
| `Alt+Shift+H` | Highlight the selection |
| `Alt+Shift+N` | Add a note to the selection |
| `Alt+Shift+D` | Dark mode on this site |
| `Esc` | Put the current tool away |
| `Cmd/Ctrl+Z` | Undo, while a tool is active |
| `Delete` | Delete the selected drawing |
| `Shift` while drawing | Straight line, square, circle or snapped angle |

On a Mac, `Alt` is the Option key. Change the first four at `chrome://extensions/shortcuts`.

## Privacy

Your marks stay in this Chrome profile. There is no account, server or analytics, and the extension makes no network requests. It needs access to all sites because it can't know in advance which page you'll want to mark.

## Limits

- Marks don't sync between devices, and removing the extension deletes them.
- It can't run in Chrome's PDF viewer, on `chrome://` pages or in the Chrome Web Store.
- Small drawings follow the nearest word. If the words around it wrap differently in a narrower window, a long underline can end up slightly off.
- If a highlighted passage is rewritten, its note stays in the list, marked as not on the page.

## Development

There is no build step and there are no dependencies. Edit the files in `marginalia/` and reload the extension.

```bash
npm test               # both suites
npm run test:local     # local pages only, works offline
npm run screenshots    # regenerate docs/images
```

Tests need Node 20 or later and an installed Chrome. They drive it with real mouse and keyboard input in a temporary profile, so your own is never touched. Set `CHROME_PATH` if Chrome is somewhere unusual.

- [ARCHITECTURE.md](ARCHITECTURE.md): how it works, and how marks find their place again
- [DESIGN.md](DESIGN.md): how it looks and behaves, and why

## License

[MIT](LICENSE). Use it, change it and share it.
