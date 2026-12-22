# cubehaus algorithms v1

Use index.json to choose a set by set id, puzzle size and goal. Read only its
file. Check sha256 against the bytes from the same release. The version is
the directory name. Cache by digest and revalidate the index. No account or
network is needed after download. coverage.json lists active family and
variant counts by case and whether a previous default changed.

Each set gives its name, stage, goal, enumeration, optional parent, verification
date (UTC), expected coverage and cases. A case has a permanent id, a key
unique in its set, a label, a representative state, tags, optional recognition
facts and a preferred move string. State is the trainer picture code, or the
five letters below for additional pair cases. Use id for storage. Label order
and preferred moves can change. Techniques in tags mean at least one variant
exists. Look at that variant before recommending the technique.

A family id groups executions under changes of grip, reflection and end U
adjustments. It is an index, never an instruction to turn the cube. Use
variants[].moves, space-separated face turns with apostrophe for reverse,
2 for half turns, lower case or w for wide, M E S for slices, x y z for
rotations and a numeric prefix for layer depth. A variant is identified by
case id and moves. For a saved choice, look for the exact live moves first,
then a live variant whose `aliases` include those moves, then an exact
retired variant. Use the kept variant's moves, setup and auf together.
Each catalogue alias records the original moves, auf and source, plus
sourceRank where known. Trainer algorithms carry just the move strings
in their aliases. A personal addition still matches its exact moves.
Source catalogue means the pre-existing repository set. Source pair-paths
means local search in U and three-turn insertions with optional D offset
(up to 11 turns retained), plus outer turns through depth six. Both are
MPL-2.0. Generators lists written turn types. HTM, STM and QTM count the
word alone. Seconds estimates execution including the picture setup.
Regrips counts changes for the word. Estimates depend on the scoring profile.

For F2L, source `regrip` means an alternate writing generated from the
same sticker transformation. A front or back sequence can be turned with
either hand after a y rotation. A neighbouring U can combine with the
rotation (`U y'` becomes `d`, `U' y` becomes `d'`). Use the writing's own
auf. The builder moves stacked opening U turns into that field, keeping
the wide or rotated grip. It also writes a matching D offset and rotation
as one wide turn (`D y` becomes `u`). The old spelling remains an alias.
A final rotation restores the original centres for the next pair and
counts towards the time estimate.

When matching pasted F2L moves, use `familyId(moves, entry)`. A family
first published with only a wide or slice spelling keeps its original id.
Its optional canonicalId gives the equivalent fixed-frame key. Where both
ids already existed, the old duplicate remains retired for saved choices.

## Choosing an insertion

1. Use f2l for FR, f2l-left for FL, f2l-back for BR and f2l-back-left for BL.
   Fix centres with the solved cross on D. If given a case id, look it up
   directly. For a live pair XY write down the faces showing D,X,Y on the
   corner then X,Y on the edge. For each U turn replace F,R,B,L with L,F,R,B
   respectively on each piece containing U. Leave lower pieces alone.
   The least of the four strings alphabetically is key. Keep the first
   number of turns that reached it.
2. Keep only active variants where every slot in requires may be changed.
   If none were specified, protect all other slots. An open case can require
   another slot just to contain a piece. Never sacrifice a completed pair.
   preferred only needs slots the case's own pieces stand in. A corner on
   top stands in none. The other writings keep their slots in requires.
3. For the picture, prefix auf quarter turns of U. For a live pair instead
   add the count from step 1 to setup modulo four. Counts 0,1,2,3 mean
   no move, U, U2, U'. For the picture, take the first legal variant of
   each family in catalogue order. For another grip give the corrected moves
   and describe time as a picture estimate. The app rescores the exact grip.
   A beginner can prefer fewer different turn types then fewer turns.
4. Explain what the move saves and what may move. crossLeaves allows temporary
   movement, the cross returns. preservesEO means no edge flips in the net
   transformation. keyhole names the borrowed slot. offset and restore give
   the D turns. Only call it a pseudo pair if the extra piece in pseudo
   shows its colours in the listed face order **after** setup. Otherwise
   it is still a valid keyhole insertion. Never infer that a second slot
   finishes from the target alone.

For example, with FR to solve and FL free, D R U' R' D' can insert FR
while leaving DFR home. If DFL also shows D,F,L on L,F,U respectively
before the D turn, this inserts the mismatched DFL corner and FR edge
together. The last D' restores the cross. Check both pieces before making
that claim.

Pair probability assumes a uniform location and orientation for one
unsolved pair after the cross, without conditioning on completed slots.
Recognition lists visible colours on U,F,R in canonical grip, corner first.
Mirror gives a reflected id. Inverse lists the cases reached by reversing
known executions. Missing fields mean unknown or inapplicable.

## Second pass

Choose the immutable path in index.json for an exact release. The short
file path revalidates. Both contain identical JSON. Source ids
tracker, cc0 and list numbers identify the input move lists. Search and
offset are local MPL-2.0 searches. Use preferred for the single default
and keep the exact case id and moves of a saved choice, even if retired.
For ranked sets, sourceCount counts independent listings of the family.
F2L compares each proposed default with the exact Build 94 writing,
including the picture adjustment. A different family can cost at most
3% more. Equal publisher counts allow no slowdown. If the previous
default stays, its family comes first. The remaining families follow
publisher count. At a given count, group writings within 3% of the
fastest remaining writing. Prefer fewer F and B turns, then fewer cube
rotations, then support from list44 (`trusted: true`), then lower cost.
The flag adds no extra vote. Filter by free slots before ranking.
Then the writings people use go first (`src/written.ts`, `preferWritten`).
What counts is how many publishers print the same hand turns for any slot,
in the mirror or from behind. These writings go under the others of their
family, and a published family with nothing else goes under the other
published ones:

- a slice (S, E, M) that fewer than two publishers print so
- two changes of grip on the way, or one with a single side turn before
  or after it, that fewer than two print so
- a B turn or a wide turn that nobody prints so
- an opening y2 that nobody prints for this slot
- a wide turn beside the rotation that undoes it

A grip nobody prints stands above a printed one of its family only if it
is more than 8% faster. The default stays unless it breaks one of these
rules itself or needs a slot that may be solved. Then the best writing of
its family takes the place if it costs at most 8% more, else the first
published family that costs at most 3% more. Both count from the cheaper
of the default and the Build 94 one. With neither the default stays,
except one that can cost a slot. `f2l-written-history.json` names the
defaults that gave way.

Turns that undo each other, or make one turn, are written as that turn,
with the publishers of the longer spelling, which stays as an alias.
A last layer spelt with three kinds of wide turn is a writing people do
not use either (`layerFault`). The trainer marks all of these `odd`. The
app shows them only with the whole list, so a case can open with fewer
rows.

Last come the counts of what strong solvers turned in recorded solves
(`sources/solves.json`, `src/used.ts`): for a case and an execution, the
number of solvers and of solves, two-handed and one-handed. A writing
with five solvers or more, and at least twice as many as the default,
becomes the default. If it costs over 10% more, averaged over the four
angles, it goes second. The limit is 15% where no solver uses the
default and ten or more use the other. Elsewhere the counts only order
families that have as many publishers and times within 3%, from two
solvers on. The count goes to the turns once, whatever grips they are
listed in. The one-handed OLL and PLL lists follow the one-handed counts,
with the mirror's solvers added. `solves-history.json` names the old
defaults.
Source `solves` marks a writing on no list that five solvers use.

In every set a writing that takes over two seconds and over twice the
default goes under the rest. The trainer lists leave it out and keep it
for whoever chose it.
An execution can have a search origin and still be listed. The optional
listed flag identifies a directly observed execution. The optional sourceRank
records its best position in the reference across equivalent writings.
Source `own` comes from `packages/algs/sources/own.json`. Each entry names
the set, full case id and moves. The builder checks the named case on the
cube. Use a separate entry for each set the algorithm belongs to. OLL,
PLL, COLL, CMLL, WV, VLS, ZBLL and SB accept these entries. They count
as one publisher per family after the default has been chosen.

Alternatives with the same turns share one row across picture adjustments,
closing rotations and final U turns. On a last layer the kept spelling
has no opening y and no turn undone by the next one (`R R'`), and the
published spelling stays an alias. Internal grip changes, wide turns and
mirrors keep separate rows. Show the first
live variant of each family before offering alternate grips.
coverage.json counts new outside families per case and flags outsideFirst
for a winning outside execution at the stored angle.

For wv, vhls, vls, zbls and zbll invert pictureMoves when present,
otherwise invert preferred. Each
variant starts with its listed auf and solves from there. Empty families
mean open. Related ids link overlapping goals. State equals the key.
Top corners run UFR, URB, UBL, ULF and edges UF, UR, UB, UL.

- wv encodes four twists after R U' R'. vls prefixes four edge flips
  and a hyphen. The direct insertion is included.
- vhls prefixes the insertion number to flips. In order from zero the
  insertions are R U' R', R U R', F' U F and F' U' F.
- zbls prefixes the FR pair code to flips. Turn the top so the pair
  corner, or the edge if only it is up, is first. With both down take
  the least cyclic flip string. The pair code gives corner position,
  twist, edge position and flip. The home positions are 4 and 8.
- zbll uses the full last-layer key modulo U before and after. Finish
  with a U adjustment as needed. PLL is included and solved is omitted.

Use loadLayer(set).then(db => db.byTag(mask)) for VLS edge flips
or the least cyclic ZBLL corner twist string. The 0000 tag gives WV or
PLL respectively. Each load reads only the named set.

For sb use loadSecondBlock() or the cases in sb.json. The key is the
FR pair modulo U. The first block, DR and the back-right pair stay
solved. DF and DB are free. The first case setup fixes the picture.

For a specific writing use setupOf(set, variant) from @cubehaus/algs/trainer
and follow it with variant.moves without adding auf. Passing a trainer
algorithm instead gives the setup for its startOf display. The case setups
are the original reference positions, before any adjustment for a grip.

For D insertions comparison gives a plain move and its picture auf with
the same slots available. Positive savedSeconds favours the D insertion.
The partner field describes a possible mismatched partner that can need
pairing first. Only pseudo denotes the original joined insertion.

## Bulk paste

In the app use `await pasteAlgorithms(block)` from `@cubehaus/algs/base`.
It loads the indexes on demand. Each physical line gets a one-based line
number, status and matches. Paste one word per line. Comments start with
`//`. Numbering, labels, tabs, rotations, slices, wide turns, parentheses
and repeats such as `(R U R' U')2` are supported. Lowercase faces mean
wide turns. Write `2R` for the inner slice of a big cube. Keep labels
outside the sequence. A single move letter can be ambiguous as a label.

A recognised line can have multiple matches. Each gives set, caseId,
moves, auf, optional slot, requires, rank, seconds and bestSeconds.
Rank is one plus the number of faster eligible families at the pictured
angle with those slots free. Equal times tie. bestSeconds is null when
there is no eligible comparison. Use the returned moves for saving.
The reader applies auf separately. An unknown line gives the parsed
word, whether the inverse preserves the cross and which slots it moves.
A null cross result means there is no 3×3 reading. For reduction words
check reductions for the count of mixed centres by size. Unreadable
lines include malformed groups, blank lines, lines longer than 8,192
characters and expansions beyond 256 turns.

Pass the chosen matches to `await savePersonalBatch(settings, accepted,
addedAt)` in apps/web/src/db/personal-algs.ts. Use Unix milliseconds.
The store rechecks the full selection before one settings transaction.
Each addition gets its own sync key. Existing preferences stay unchanged.
