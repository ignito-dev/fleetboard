# Writing a theme

A theme is a folder. The folder's name is the theme's name, and the smallest theme is one
file:

```
my-theme/
  theme.css        required: colours, fonts, shapes, and any rules of your own
  theme.js         optional: behaviour CSS cannot do
  thumb.png        optional: 480 × 270 image for the phone picker
  fonts/           optional: the theme's typefaces, as .woff2
    licences/      the licence text of each typeface
```

```css
/* my-theme/theme.css: a complete theme */
:root {
  --bg: #20303a;
  --card: #2c404c;
  --card-down: #26343d;
  --border: #54707f;
  --series: #ffd27a;
}
```

Anything a theme leaves out keeps the Default theme's value, so start small and take over
as much as the idea needs. Default is dark: a theme that changes the surfaces should set
`--bg`, `--card`, `--card-down` and `--border` together, and a light theme the text colours
and `color-scheme` as well.

## Where it goes

- **Your own theme:** drop the folder into `~/.fleetboard/themes/`. Nothing to register and
  nothing to restart: open the display with `?theme=my-theme`.
- **A theme that ships with Fleetboard:** put the folder in this `themes/` directory.

Names are lowercase letters, digits and hyphens. A folder in `~/.fleetboard/themes/` wins
over a built-in theme of the same name. `fleetboard themes` lists what the hub can see.

## Seeing your work

```sh
fleetboard shot my-theme                 # in this repository: npm run shot -- my-theme
```

writes seven screenshots with made-up machines to `./fleetboard-shots/`: one machine, four,
seven, twelve, six with one shown larger, a tablet, and a phone held upright. Look at every
one. `fleetboard shot --help` lists the options for a single view of your own, such as
`--machines 9 --size 3840x2160`.

In a browser, `/?demo&theme=my-theme` shows the same made-up machines live, and
`?demo=7` or `&primary=Mac%20mini` change the layout. A screenshot holds the alert rings
at their brightest; in the browser they pulse.

Run `fleetboard shot --thumbnails` in a checkout to rebuild all bundled previews.
Drop-in themes without a preview appear by name.

## What a theme may do

Treat the theme as the whole screen, not a coat of paint. A theme may:

- restyle anything on the page;
- move the summary line to where its idea would put it (a terminal's status line sits at
  the bottom, a desktop's menu bar at the top);
- rearrange the parts inside a card;
- change how the cards sit on the screen: margins, gaps, even their placement
  (`wall.js` sets each card's grid position inline, so overriding it needs `!important`);
- add furniture of its own with `theme.js`: a desktop, a taskbar, an assistant that pops up.

## What must stay true

The display has a job: someone glances at it from across a room and knows whether an agent
needs them.

1. **The card border keeps its meaning.** Steady and quiet green while agents work. A ring
   that breathes, in amber, when a thread waits on the owner. A heavier ring that beats
   twice, in red, when a thread failed. Neutral and dashed when the machine is offline:
   never red, and its old readings faded. The pulses are built in and change only opacity;
   a theme sets the ring's colour, width and style.
2. **Nothing is lost.** Every machine and everything on its card stays visible and
   readable, with one machine or twelve, on a TV, a tablet and a phone. Nothing overlaps
   and nothing is cut off. Do not change the words.
3. **It reads from 2 to 4 metres on a bad TV.** Text has at least 4.5:1 contrast against
   the surface it sits on: compute it. Near-identical dark tones crush into one and thin
   pale lines vanish.
4. **Colour means state.** Green, amber, red and blue stay distinguishable from each other
   and from the trend-line colour, also for colour-blind viewers, and each state is told
   by a shape or a word as well as its colour.
5. **It runs on a Fire TV stick.** A weak GPU and an older Chromium: no `color-mix`,
   `oklch`, CSS nesting, `@property`, backdrop blur or large blurred shadows. Nothing may
   animate continuously. Something that appears now and then may fade or slide, using
   opacity and transform only.
6. **Sizes are in rem.** The root font size follows the screen width, so a 1080p TV and a
   4K one show the same layout.
7. **Five text sizes.** `--t-caption`, `--t-body`, `--t-title`, `--t-figure`, `--t-hero`.
   Change their values if the theme needs to. Do not add a sixth.

## How it loads

The page always loads `default/theme.css` first, then the chosen theme's `theme.css`, and
sets `data-theme="my-theme"` on `<html>`. Only one theme is ever loaded, so its selectors
need no prefix. `theme.js`, if there is one, is loaded as a module after the page.

## The tokens

Every colour, font and shape the layout uses is a custom property. Set them on `:root`.

| Token | Where it shows |
| --- | --- |
| `color-scheme` | `dark` or `light`, for the browser's own controls |
| `--bg` | the page behind the cards |
| `--card` | a machine's card |
| `--tile` | each of the four readings on a card |
| `--border` | card border when nothing is happening; chip and badge outlines; the rule above each thread row; the baseline under a trend line |
| `--tile-line` | outline of each reading |
| `--tile-rule` | optional: the line between two readings. Set it, and make `--tile-line` transparent, to split the readings with rules instead of boxes |
| `--fg` | main text |
| `--muted` | secondary text: labels, thread context, ages |
| `--faint` | least important text; the dot of an idle or offline machine |
| `--series` | trend line, its end dot, and the filled part of a disk meter |
| `--series-wash` | the area under a trend line |
| `--series-track` | the empty part of a disk meter |
| `--success` | working |
| `--info` | done |
| `--warning`, `--warning-fg`, `--warning-track` | waiting on the owner: as a fill, as text, and as the track of a disk over 90% full |
| `--error`, `--error-fg`, `--error-track` | failed: as a fill, as text, and as the track of a disk over 97% full |
| `--line-working` | card border while agents work |
| `--working-extra` | extra thickness for that line, drawn inside the card |
| `--line-attention` | the steady border of a card waiting on the owner; also outlines the amber chip |
| `--ring-attention`, `--ring-attention-width`, `--ring-attention-style` | the ring that breathes over it |
| `--line-failed` | the steady border of a card with a failure; also outlines the red chip |
| `--ring-failed`, `--ring-failed-width` | the ring that beats twice over it |
| `--card-attention`, `--card-failed`, `--card-down` | the card's background in those states and when offline |
| `--edge` | card border width |
| `--radius`, `--radius-small`, `--radius-pill` | corners of cards; of readings and the badge; of chips and meters |
| `--dot-radius` | status dots and the end dot of a trend line |
| `--spark-width` | trend line thickness: an SVG stroke width, no unit |
| `--meter-height` | disk meter height |
| `--label-case`, `--label-spacing` | `text-transform` and `letter-spacing` of the small labels |
| `--font`, `--font-title`, `--font-figures` | everything; machine names; the big numbers and the clock |
| `--t-caption` … `--t-hero` | the five text sizes |
| `--gutter`, `--pad` | space between cards; padding inside them |

Inside a card, `--surface` is the card's current background. Use it for anything that has
to look cut out of the card, such as a title that interrupts the border.

## The page

`public/wall.css` is the layout and `public/wall.js` builds this from the hub's data every
few seconds. Read both before restyling.

```
body
  header#summary
    span.hero [data-tone=warning|error]     "3 threads need attention"; the count is in <b>
    span.fact                               "9 working", "3 of 4 machines online"
    span.spacer
    span.fact                               "Trends: last hour"
    span.badge [data-tone=error]            "Demo data", or the hub not answering
    span.clock
  main#machines                             a grid; wall.js sets its columns
    section.card                            one per machine; wall.js sets its grid position
        [data-alert=working|attention|failed|down]   what the border says
        [data-stale]                                 not live: readings are old
        [data-w=narrow|compact] [data-h=short]       smaller sizes, see below
      div.card-head
        div.name > span.dot[data-tone] + h2
        div.chips > span.chip [data-tone=warning|error]      counts; the number is in <b>
      div.tiles                             CPU, Memory, Workers, Storage
        div.tile
          div.tile-top > span (label) + span (detail)
          div.tile-value > small (unit)
          div.spark > div.spark-plot > svg (path.spark-area, path.spark-line) + span.spark-end
        div.tile                            Storage
          div.tile-value.disk-worst         shown only on compact cards
          div.volumes > div[.fullest] > div.volume-top + div.meter[data-tone] > i
      ul.threads
        li.thread [data-tone=warning|error|success|info|muted]
          [data-completed]                            optional history row, only in spare space
          div.state > span.dot[data-tone] + span     "Approval", "Working", "Failed" …
          div.title
          div.meta                                   project · model · branch, or the error
          div.age
        li.more                                      "Page 1 of 3" if space allows
      div.note                              instead of the list when there are no threads
```

### Card sizes

A card that has a smaller share of the screen shows less, so the threads keep their room.
The rules are at the end of `wall.css`.

- `data-w="narrow"` (about a third of the width): no captions on the readings, no thread
  context.
- `data-h="short"` (a third of the height): no trend lines, only the fullest disk.
- `data-w="compact"` (a quarter of the width): the four figures on one line and the
  threads, nothing else.

`wall.js` measures how many whole thread rows fit and cycles through the rest every
ten seconds. Keep rows a consistent height and the elapsed time as large as the title.

## Fonts

A Fire TV has almost no fonts, so a theme bundles every typeface it uses. Open licences
only, nothing loaded from another site.

```sh
npm pack @fontsource/<name>      # in a temporary folder, then unpack it
```

Copy the `latin-<weight>-normal.woff2` files you need into the theme's `fonts/` and the
licence text into `fonts/licences/`. File names are lowercase letters, digits and hyphens.
Three weights per family at most.

```css
@font-face {
  font-family: "Newsreader";
  font-weight: 500;
  font-display: swap;
  src: url("fonts/newsreader-latin-500-normal.woff2") format("woff2");
}
```

## Scripts

`theme.js` is for what a stylesheet cannot do. It runs only while its theme is selected.

- Put your elements directly in `document.body`. `wall.js` replaces what is inside
  `#summary` and `#machines` every few seconds, so anything added there is lost. Reading
  from them is fine, and is how a script learns the state of the wall.
- Plain JavaScript: no libraries, no network requests, and timers that fire rarely.
- Anything that appears by chance must also appear on demand through the address
  (`?diskette`, `?bsod`), so it can be screenshotted and shown off.
- Never cover a card that needs the owner for more than a few seconds.

## Before you call it done

- [ ] All seven screenshots looked at, more than once, after the last change
- [ ] The attention, failed and offline cards are each unmistakable, and not garish
- [ ] Seven and twelve machines: nothing crowded, clipped or misaligned
- [ ] Contrast computed for every text and surface pair you set
- [ ] No banned CSS, no continuous animation, no fonts from elsewhere
- [ ] Licence texts are in `fonts/licences/`

## Themes worth reading

- `default/` is the reference: every token, and almost nothing else.
- `terminal/` cuts each machine's name into its card border.
- `retro-dialup/` has a script: a taskbar, an assistant and a blue screen.
- `pspsps/` hides the cards and draws the whole screen on a canvas from the same data.
