# Architecture

Marginalia is a Manifest V3 extension in plain JavaScript: no framework, no build step, no dependencies. Almost everything happens in a content script. The background worker only passes on clicks and shortcuts.

The difficult part is not drawing marks but putting them back. A page can be re-rendered, edited, resized or navigated without a reload, and the marks have to end up beside the same words.

## Overview

```mermaid
flowchart LR
  user(["Toolbar icon<br>or shortcut"]) --> bg["background.js<br>service worker"]
  bg -- message --> content

  subgraph tab["Content script, isolated from the page's own code"]
    anchor["anchor.js<br>find places by words"]
    dark["dark.js<br>dark mode"]
    ui["ui.js<br>icons, styles, elements"]
    sketch["sketch.js<br>hand-drawn shapes"]
    content["content.js<br>state, tools, events"]
    anchor --> content
    dark --> content
    ui --> content
    sketch --> content
  end

  content <--> storage[("chrome.storage.local")]
  dark <--> storage
  content --> hl["CSS highlights<br>text colours"]
  content --> marks["Drawing layer<br>SVG"]
  content --> tools["Tools layer<br>toolbar, notes, list"]
```

| File | Job |
|---|---|
| [`manifest.json`](marginalia/manifest.json) | Permissions, shortcuts and script order. The fixed `key` keeps the extension's ID the same wherever the folder lives, so moving it doesn't orphan saved marks. It is a public key, not a secret. |
| [`background.js`](marginalia/src/background.js) | Forwards the icon click and shortcuts. Injects the scripts into tabs that were open before the extension was installed. |
| [`anchor.js`](marginalia/src/anchor.js) | Turns a place in the page into a description, and back. |
| [`dark.js`](marginalia/src/dark.js) | Detects dark pages and applies dark mode, before the first paint where possible. |
| [`sketch.js`](marginalia/src/sketch.js) | Generates the shapes' wobbly paths. |
| [`ui.js`](marginalia/src/ui.js) | Icons, styles, and the shadow roots the interface lives in. |
| [`content.js`](marginalia/src/content.js) | Everything else: state, saving, tools, notes, the list and page events. |
| [`page.css`](marginalia/src/page.css) | The only styles applied to the page itself: highlight colours and the dark filter. |

The content scripts run in manifest order and share one global, `MG`, which the page can't see.

## Leaving the page alone

Wrapping highlighted text in `<mark>` elements is the obvious approach, but it breaks sites built with React, which expect to be the only thing editing their HTML. Marginalia never changes anything inside `<body>`.

- **Highlights** use the [CSS Custom Highlight API](https://developer.mozilla.org/en-US/docs/Web/API/CSS_Custom_Highlight_API), which colours ranges of text without adding elements.
- **Drawings and tools** sit in two `<marginalia-ui>` elements next to `<body>`. Both use closed shadow roots, so page styles don't leak in and page scripts can't read your notes.
- **Dark mode** sets attributes and one CSS variable on `<html>`.

If a site removes the extension's elements, they are put back.

## Finding the place again

![A circled phrase stores its distance from the nearest word. A tall box stores its position relative to the first and last paragraphs beside it.](docs/images/anchoring.svg)

### Text

`TextIndex` joins all the page's text into one string with the whitespace removed, remembering where each character came from. A highlight stores its own words, 40 characters either side, and its position:

```js
{ exact: 'latencyandcost', prefix: '…Agenticsystemsoftentrade', suffix: 'forbettertaskperformance…', start: 5120 }
```

```mermaid
flowchart TD
  a["Search the page for the exact words"] --> b{"Found?"}
  b -- "once or more" --> c["Score each match by how much<br>of the surrounding text agrees"]
  c --> d{"Under 8 characters and almost<br>nothing around it agrees?"}
  d -- no --> e["Use the best match<br>position breaks ties"]
  d -- yes --> x["Leave it unplaced"]
  b -- no --> f{"48 characters or more?"}
  f -- no --> x
  f -- yes --> g["Look for its first and last 20 characters,<br>at a similar distance apart"]
  g -- found --> e
  g -- "not found" --> x
```

An unplaced mark is never deleted. It stays in storage, highlights still show in the list, and it returns if the text does.

### Drawings

When a stroke ends, `anchorStroke` picks one of two kinds of place:

| | Anchored to a word | Anchored to blocks |
|---|---|---|
| **When** | Under 110px tall and close to text | Everything else |
| **Examples** | Underlines, circled phrases, short arrows | A box around a paragraph, a line down the margin |
| **Stores** | Pixel offsets from one character | Edges relative to the paragraphs or pictures at its top and bottom |
| **When the page reflows** | Moves with the word, scales with the text | Stretches with the blocks |

A shape is stored as just its two corners. Its path is generated each time from those points and its ID, so it always wobbles the same way.

## Data

Two kinds of record live in `chrome.storage.local`.

```mermaid
erDiagram
  PAGE ||--o{ HIGHLIGHT : items
  PAGE ||--o{ DRAWING : items
  PAGE {
    string key "page: plus the cleaned address"
    string title
    string url
    number updated
    string rev "identifies the last write"
  }
  HIGHLIGHT {
    string id
    string type "text"
    string color
    string quote "shown in the list"
    string note
    object anchor "exact, prefix, suffix, start"
  }
  DRAWING {
    string id
    string type "stroke"
    string tool "pencil, marker, rect, ellipse, arrow, line"
    string color
    object place "word or block anchor, plus points"
  }
  SITE {
    string key "site: plus the hostname"
    boolean dark
    boolean barOff "no colour bar on selection"
  }
```

The page address is cleaned so that the same article always has the same key. Tracking parameters such as `utm_source`, `#section` links and trailing slashes are dropped. Other parameters are kept, because on some sites they identify the article.

## How a change flows

`items` is replaced on every change and never modified in place. Undo is therefore just a stack of earlier arrays, up to 100, and lasts until the page is left.

```mermaid
sequenceDiagram
  actor You
  participant A as This tab
  participant S as chrome.storage
  participant B as Same article, other tab
  You->>A: finish a highlight, note or drawing
  A->>A: commit(): remember old items, swap in new ones
  A->>S: save the page with a new rev
  A->>A: refresh(): place, paint, lay out
  S-->>A: changed, but rev is ours, so ignore
  S-->>B: changed, unknown rev
  B->>B: adopt items and refresh
```

## Starting up

```mermaid
sequenceDiagram
  participant P as Page
  participant D as dark.js
  participant C as content.js
  P->>D: document starts
  D->>D: site remembered as dark? Apply now, so there's no white flash
  P->>C: DOM ready
  C->>D: is this page dark by itself? If so, remove the filter
  P->>C: page loaded, or 2.5 seconds passed
  C->>C: load marks, find their places, paint
```

The pause before adding anything gives the site's own scripts time to take over the HTML first.

## Keeping up with the page

| What happens | Response |
|---|---|
| Content is added, removed or replaced | A `MutationObserver` discards the text index. Broken marks are looked up again, at most about once every 1.2 seconds. |
| The layout changes size, or a picture loads late | Drawings are laid out again on the next frame. |
| An inner area scrolls | Drawings are laid out again. Ordinary page scrolling costs nothing, as the layer moves with the page. |
| The address changes without a reload | Checked every 700ms and before each new mark. The old page's marks are swapped for the new one's. |
| The extension is reloaded | The new copy sends a `marginalia:stop` event, and the old one shuts down. |

The observers only start once a page has marks.

## Dark mode

One filter on `<html>` inverts the lightness and rotates the hues back, and a second filter undoes that for pictures and video. This works on any site without analysing its styles. The cost is that elements which were already dark, such as a black banner, turn light.

Before applying it, `nativeDark()` samples the background at four points down the middle of the window. If most are dark, the page is left alone.

## Tests

[`tests/harness.mjs`](tests/harness.mjs) starts the installed Chrome with a temporary profile and controls it over the DevTools protocol, with no test framework.

- [`marks.test.mjs`](tests/marks.test.mjs) uses local pages built to be awkward: re-rendering, in-page navigation, inner scrolling, a strict security policy, already dark.
- [`article.test.mjs`](tests/article.test.mjs) uses a live article, and closes and reopens Chrome to prove that marks persist. It can fail if that article is rewritten.

The tests send the same messages as the toolbar icon and shortcuts, but don't click the icon or press the shortcuts themselves.

## Where to change things

| To add | Start at |
|---|---|
| A highlight colour | `MARKER` and `MARKER_INK` in `content.js`, plus three rules in `page.css` |
| A shape | `SHAPES`, `TOOLS` and `WIDTH` in `content.js`, a path in `sketch.js`, an icon in `ui.js` |
| A shortcut | `commands` in `manifest.json` and `onMessage` in `content.js` |
| A tracking parameter to ignore | `keyFor` in `content.js` |
