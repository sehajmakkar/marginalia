# Design

How Marginalia looks and behaves, and the reasons behind it. For how it's built, see [ARCHITECTURE.md](ARCHITECTURE.md).

## Principles

1. **The article comes first.** Nothing is on screen until you select text or ask for the tools. The interface is small, neutral and off to one side. The only strong colours are your own marks.
2. **Marking shouldn't interrupt reading.** Select and pick a colour: two actions, no dialog, no save button.
3. **Never lose someone's notes.** Everything saves as you go. Deleting a note or clearing a page offers Undo. If a passage disappears from an article, its note is still listed.
4. **Behave like paper.** A mark stays where it was put, and reads as something drawn by hand on the page.

## The toolbar

![The toolbar at the right edge, with the options for a selected arrow beside it](docs/images/shapes.png)

It sits on the right edge, vertically centred, because articles leave space there and their navigation is usually at the top. Tools are grouped by purpose:

| Group | Tools |
|---|---|
| Mark | Highlight text, Draw, Shapes, Laser |
| Adjust | Move, Eraser, Undo |
| Page | Dark mode, List, Close |

**Draw** and **Shapes** each hold several tools behind one button, shown by a small corner triangle. The button takes the icon of whichever tool you used last. Colours and variants open beside the toolbar instead of inside it, so it never grows or shifts, and they hide while you draw.

## Choosing and leaving tools

```mermaid
stateDiagram-v2
  [*] --> Reading
  Reading --> ToolsOpen: icon or shortcut
  ToolsOpen --> Reading: icon or Close
  ToolsOpen --> Drawing: choose a tool
  Drawing --> Selected: finish a shape
  Selected --> Drawing: draw another, or Esc
  Drawing --> ToolsOpen: Esc, or choose it again
  note right of Reading: Selecting text and hovering over notes work here
  note right of Selected: Drag to move, handles to resize, Delete to remove
```

`Esc` always backs out one step: note, colour bar, selected shape, tool, then list. A finished shape is selected immediately, because the first attempt is rarely quite right.

## Highlights and notes

![A note open under its highlight](docs/images/note-hover.png)

- The colour bar appears above the selection, where it doesn't cover what comes next. Notes open below.
- A **dot** at the end of a highlight means there's a note. Without it, you'd have to hover over everything to find out.
- Notes appear after 120ms and stay for 280ms after the pointer leaves, long enough to move onto the card and press **Edit**.
- Clicking a highlight edits it. Clicking a highlighted **link** still follows the link, so those show their card on hover instead.
- A new highlight that fully covers an older one replaces it, unless the older one has a note.

## Drawings

Shapes are drawn with two slightly uneven passes, like a quick pen sketch. They are clearly notes *on* the article, never mistaken for part of it. The unevenness is fixed for each shape, so it doesn't shimmer while being dragged or change between visits.

The laser is the exception to everything lasting. It's for pointing while you talk or share your screen, so it fades in just over a second and is never saved.

## Colour

![Highlighter, marker and pencil palettes, and the interface colours](docs/images/palette.svg)

There are three palettes because the tools need different things. **Highlights** sit behind text and must be pale. The **marker** is laid over text at 36% opacity, so its colours start out stronger. The **pencil** makes thin lines and needs dark, saturated ink.

Each tool remembers its own colour while the page is open. The pencil and shapes start in red, which stands out from black text.

### In the dark

![The article in dark mode](docs/images/dark.png)

Dark mode flips the page and Marginalia together, so the toolbar and drawings adapt without separate styles. Highlights start from deeper shades so they stay vivid after flipping. The background is a soft near-black instead of pure black, and pictures are dimmed slightly so they don't glare.

On a page that is already dark, nothing is flipped. The interface uses its own dark colours, highlighted text turns dark to stay readable, and the graphite pencil draws in off-white.

## Type, shape and size

| | |
|---|---|
| Typeface | The system's own, 14px. Pages load many fonts; this shouldn't be another. |
| Corners | 10px on floating boxes, 6px on buttons inside them |
| Shadow | One soft shadow, the same everywhere |
| Buttons | 34px in the toolbar, 30px in notes |
| Icons | 24-unit grid, 1.7 stroke, round ends, drawn for this project |

## Wording

- Say what happened in plain words: "This page is already dark, so there is nothing to change."
- Name the thing: "Deleted the highlight and its note", not "Item deleted".
- Offer **Undo** afterwards instead of "Are you sure?" beforehand.

## Accessibility

- Every button has a label and a tooltip, and tools report whether they are on.
- Keyboard focus is always visible, and returns to the same button when the toolbar redraws.
- Text selected with the keyboard gets the colour bar too.
- Jumping to a highlight respects the system's reduced motion setting.

**Known gaps:** drawing needs a pointer, highlights aren't announced to screen readers, and colour is the only difference between highlights.

## Left out on purpose

- **An account or sync.** Notes about what you read are private, and storing them locally is the simplest way to keep them so.
- **A button floating on every page.** You'd see it far more often than you'd use it.
- **Every Excalidraw feature.** This is for marking up someone else's page, not making diagrams. Text labels would be the most useful next addition.
