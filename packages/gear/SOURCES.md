# Gear data sources

Gathered on 2026-12-24 from makers' pages, shop product pages, shop and maker
guides, wikis and published interviews. Every entry carries its own links. The
texts were written for this package; no source text, picture or logo is kept here.

## How it was read

Each source has a `read` field:

- `page`: the page itself was opened.
- `search`: the page was read as a search engine's digest of it, not opened.
  Most entries still rest on these. A digest can drop a detail or mix up two
  versions, so open the link before showing a figure as certain.

A check on 2026-12-24 compared the set-ups, the 3x3 flagships since 2018 and the
lube ratings marked `maker` or `several` with the pages themselves. What did not hold was
corrected or emptied. An empty field in a flagship therefore often means "not
confirmed", not "never published".

No request went to speedcubedb.com or cubedb.net. Sites that answered with a refusal
(Speedsolving, NamuWiki, PiCube) or a rate limit (TheCubicle, SpeedCubeShop, tribox,
Cubelelo's product pages, partly GAN) were not worked around, and Cubestore.gr bars
automated readers in its robots file. Their unopened pages stay marked `search`.

## Lubes

Scales run from 0 to 5 in half steps. A missing scale means nobody said enough.

|Scale|0|5|
|---|---|---|
|`viscosity`|like water|50,000 cSt and above|
|`speed`|holds the cube back hard|the fastest there is|
|`control`|none added|strong resistance|
|`gumminess`|none|very soft and sticky|
|`smoothness`|rough|very soft, even turn|
|`longevity`|hours to days|months to years|

Stated viscosity goes onto the scale like this: 300 cSt 0.5, 1,000 cSt 1,
2,000 to 3,000 cSt 1.5, 5,000 cSt 2, 10,000 cSt 3, 30,000 cSt 4, 50,000 cSt and
above 5. A line numbered from 1 to 5 keeps its own numbers, so Weight 3 of one
shop need not equal Weight 3 of another.

`confidence` says what a value rests on:

- `maker`: the maker's own figure, or its viscosity put on our scale. SpeedCubeShop
  rates its own lubes from 0 to 10; those figures are halved.
- `several`: independent sources describe it the same way.
- `inferred`: our reading of words such as "low viscosity" or "slows the cube", and every
  figure whose page could not be opened. About two thirds of all values. Show them as
  estimates.

`sold` is `yes` when a shop page listed the lube without calling it
discontinued. It is not a stock check.

## Cubes

- `year` with `yearBasis: "release"` is a stated release or, failing that, the
  release date a shop gives. `listed` is the first shop listing found. TheCubicle
  shows 2018-09-11 for everything older than its present catalogue, so
  that date was not used.
- For a 3x3 flagship since 2018, size, weight, year and steps stand only when the
  maker or two opened shop pages give them. Where the shops describe different versions,
  one end of a weight range may rest on one page if the other shop's figure lies in the range.
- `sizeMm` is the edge of a cube, the side of a Pyraminx, one edge of a Megaminx,
  the height of a Square-1 and the width of a clock.
- `weightG` is without the box. `weightMaxG` is the heaviest version, or the higher
  figure where shops disagree. Shops often print the boxed weight; those were left out.
- `magnets` is the count of the fullest version.
- `adjust` counts steps. It is empty where a source only says "adjustable".
- `feel` is filled for four cubes only. Buyers' scores of one large shop were used
  when at least eight people had voted, halved to our scale. For the GAN 17 it is
  our reading of early owners' comments.
- `price` is our own class (budget, middle, flagship) from the place in the
  maker's range and the shop price. It is not sourced per entry.
- `replaced` follows the maker's line. Where no source says so, it is the order of
  the versions.
- `made` is `unknown` unless a source shows it on sale as a current model or calls it
  discontinued.

## Set-ups

Only what the maker or a shop working with the person published, and only where the
page itself was opened. `verified` is the day every value was compared with it. The
data test refuses a set-up of a named person without that date, without values, or with a
source read only as a digest. Fan posts were left out, also when they named exact numbers.

- Settings keep the name they were published with. Numbers do not carry over from
  one model to another, and one shop's "tension" can be another's "centre travel".
- `partial: true` means that settings or lubes are missing at the source. They were
  not filled in.
- `published` is the date of the article; null when the page shows none.
- `suits` is our advice, drawn from the settings. It is nobody's quote.
- GAN's table for the GAN 16 series and its article on finalists give different settings
  for Tymon Kolasiński and Matty Hiroto Inaba. Each is kept as its own entry.
- The PB WR is sold with settings that shops credit to a named solver. No page of the maker
  or the solver was found, so it is kept as a factory setting without a name.
  Shops disagree on which end of its magnet scale is the strong one.

## Lube systems

Recipes published by a shop or maker. Amounts are given only where the source gives
them. The order of steps follows the source; where it names only places,
the order is core, tracks, pieces.
