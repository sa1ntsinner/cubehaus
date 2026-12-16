# Algorithm sources

|Name|URL|Licence|Statement|Checked|robots.txt|Terms|
|---|---|---|---|---|---|---|
|cubehaus shipped catalogue, including saved alternatives|[local data](src/data/)|MPL-2.0|[repository licence](../../LICENSE)|2026-12-16|local files, no requests|local reuse|
|cubehaus pair search|[local generator](scripts/pairs.ts)|MPL-2.0|[repository licence](../../LICENSE)|2026-12-16|local computation|own search|

The first row records the repository snapshot, without certifying upstream
origins of historical entries. The first pass collected no external lists. Before adding
one, record its URL, exact licence and evidence URL, attribution, date and
both automated access decisions. Skip unclear or barred sources.

## Second survey, 2026-12-16

GitHub rows use the public [contents API](https://docs.github.com/en/rest/repos/contents)
and raw downloads. Both hosts returned 404 for /robots.txt (no directives).
[API terms](https://docs.github.com/en/site-policy/github-terms/github-terms-of-service#h-api-terms)
permit ordinary public reads within limits. No HTML crawling. The linked
repository metadata is the licence evidence unless a file is linked.

|Source and evidence|Licence|Decision|
|---|---|---|
|[CFOP tracker](https://github.com/linluiben/cfop-tracker/blob/130d32b055be06bad2e1b498f929d0ac67f1d057/LICENSE) js/algs.js at that revision|MIT|Approved, retain notice. [Downstream data licence](https://github.com/YongKahKhai/Rubik-s-Cube-Training/blob/main/ALGORITHMS-LICENSE.txt) explicitly identifies these OLL and PLL data. Skip duplicate downstream.|
|[CFOP](https://github.com/andyjudson/cfop/blob/main/LICENSE)|MIT|Skip, separate ownership of reference lists unclear and notice requires personal name.|
|[Cube trainer](https://github.com/cellonty/cube-trainer/blob/v2/LICENSE)|MIT|Skip, README credits prohibited database as main source.|
|[ZBTrain](https://github.com/loltreeman/ZBTrain/blob/main/LICENSE)|MIT|Skip, separately contributed sheets and reconstructions, redistribution unclear.|
|[Alg Trainer](https://github.com/tao-yu/Alg-Trainer/blob/master/LICENSE)|MIT|Skip, no separate clearance found for mixed lists, notice requires personal name.|
|[Lithium](https://github.com/yutu58/Lithium/blob/main/LICENSE)|MIT|Skip, provided list found for Skewb outside scope.|
|[F2L simulator](https://api.github.com/repos/lukejacksonn/cube)|none detected|Skip, no grant.|
|[ZBLL static](https://api.github.com/repos/CYRickyArAr/zbll_site_static)|none detected|Skip, no grant.|
|[cubing/algdb](https://api.github.com/repos/cubing/algdb)|GPL-3.0 per metadata|Skip, excluded licence, metadata only.|
|[kraklo/zb-trainer](https://api.github.com/repos/kraklo/zb-trainer)|GPL-3.0 per metadata|Skip, excluded licence, metadata only.|
|[j0rgedev/speedcubing-api](https://api.github.com/repos/j0rgedev/speedcubing-api)|GPL-3.0 per metadata|Skip, excluded licence, metadata only.|
|[KingJoshi/cll-recog-trainer](https://api.github.com/repos/KingJoshi/cll-recog-trainer)|GPL-3.0 per metadata|Skip, excluded licence, metadata only.|
|[4×4 sheet](https://gist.github.com/nodren/5cad80ebe2f41f040326)|unknown|Skip, no grant in search listing. No access attempted.|
|[Cube Academy](https://cubeacademy.app/algorithms/)|unknown|Skip, no grant in search listing. No access attempted.|
|[CubingAlgs](https://speedcubing.com/CubingAlgs.html)|unknown|Skip, no grant in search listing. No access attempted.|
|[Local layer search](scripts/layers.ts)|[MPL-2.0](../../LICENSE)|Own computation, no requests.|
|[Rubiks algorithms](https://github.com/ellishg/rubiks-algorithms/blob/4e9004be0be53154220c64ba170d2dbaa05cfdbf/LICENSE.md)|CC0-1.0|Approved for moves in README at that revision only.|
|[Flash cards](https://github.com/d-grasshopper/speed-cube-flash-cards/blob/main/LICENSE)|MIT|Skip, README describes third-party pictures, no clear grant for underlying sheets.|
|[CFOP website](https://api.github.com/repos/heroor/cfop)|none detected|Skip, no grant.|
|[Algdb](https://api.github.com/repos/Cride5/algdb)|LGPL-3.0 per metadata|Skip, excluded licence.|
|[Cubing algs](https://api.github.com/repos/Fantomas42/cubing-algs)|GPL-3.0 per metadata|Skip, excluded licence.|
