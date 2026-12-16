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
case id and moves. Ignore retired variants unless restoring a saved choice.
Source catalogue means the pre-existing repository set. Source pair-paths
means local search in U and three-turn insertions with optional D offset
(up to 11 turns retained), plus outer turns through depth six. Both are
MPL-2.0. Generators lists written turn types. HTM, STM and QTM count the
word alone. Seconds estimates execution including the picture setup.
Regrips counts changes for the word. Estimates depend on the scoring profile.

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
3. For the picture, prefix auf quarter turns of U. For a live pair instead
   add the count from step 1 to setup modulo four. Counts 0,1,2,3 mean
   no move, U, U2, U'. Use the lowest seconds among legal variants for
   the picture, one per family. For another grip give the corrected moves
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
tracker, cc0 and list numbers refer to move strings in SOURCES.md. Search
and offset are local MPL-2.0 searches. The preferred word preserves the
original picture. Rank eligible variants afresh, including outside variants.
coverage.json counts new outside families per case and flags outsideFirst
for a winning outside execution at the stored angle.

For wv, vhls, vls, zbls and zbll start at the inverse of preferred. Each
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
