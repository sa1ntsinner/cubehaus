import {
  cubicle,
  found,
  LUBE_GUIDE_GAN,
  LUBE_GUIDE_PL,
  LUBE_GUIDE_SCS,
  page,
  t,
} from "../source";
import type { LubeStep, LubeSystem, Place, Text } from "../types";

const step = (
  place: Place,
  lubes: readonly string[],
  amount?: Text,
  note?: Text,
): LubeStep => ({
  place,
  lubes,
  ...(amount && { amount }),
  ...(note && { note }),
});

const KEWBZ = page(
  "https://kewbz.co.uk/blogs/lubing-guides/kewbzuk-lube-combinations",
  "KewbzUK: lube combinations",
);
const NEAR_CORE = t("Close to the core.", "Ближе к крестовине.");
const ON_EDGES = t("On the edges.", "На рёбра.");
const drops = (n: string): Text => t(`${n} drops`, `${n} капли`);
const DROP = t("A drop", "Капля");
const THIN_LAYER = t("After break-in, on top.", "После раскрутки, сверху.");

export const SYSTEMS: readonly LubeSystem[] = [
  {
    id: "first-cube",
    name: t("First cube", "Первый куб"),
    by: "strefa-kostek",
    steps: [
      step(
        "pieces",
        ["adheron", "gan-1"],
        drops("2–3"),
        t("Leave the core alone.", "Крестовину не трогать."),
      ),
    ],
    gives: t(
      "A smoother turn with little risk.",
      "Более мягкий ход почти без риска.",
    ),
    suits: t(
      "Beginners who have never lubed a cube.",
      "Новичкам, которые ещё ни разу не смазывали куб.",
    ),
    puzzles: ["333"],
    sources: [LUBE_GUIDE_PL],
  },
  {
    id: "wake-a-dry-cube",
    name: t("Wake up a dry cube", "Оживить сухой куб"),
    by: "strefa-kostek",
    steps: [step("pieces", ["lubest-xmt-10", "adheron-lite"], drops("2–3"))],
    gives: t(
      "Speed without a new feel to learn.",
      "Скорость без привыкания к новому ходу.",
    ),
    suits: t(
      "A cube that has become slow and scratchy.",
      "Кубу, который стал медленным и шершавым.",
    ),
    puzzles: ["333"],
    sources: [LUBE_GUIDE_PL],
  },
  {
    id: "fast-and-controlled",
    name: t("Fast and controlled", "Быстро и под контролем"),
    by: "strefa-kostek",
    steps: [
      step(
        "core",
        ["lubest-pro"],
        t(
          "3–6 drops in all, one per spring",
          "3–6 капель, по одной на пружину",
        ),
      ),
      step("pieces", ["adheron"], t("1–2 drops", "1–2 капли")),
      step("pieces", ["dnm-37"], t("1 drop", "1 капля"), THIN_LAYER),
    ],
    gives: t(
      "A quiet core, an even base and a fast surface.",
      "Тихая крестовина, ровная основа и быстрый верх.",
    ),
    suits: t(
      "Solvers who want one all-round set-up.",
      "Тем, кому нужна одна настройка на всё.",
    ),
    puzzles: ["333"],
    sources: [LUBE_GUIDE_PL],
  },
  {
    id: "tame-a-fast-cube",
    name: t("Tame a cube that is too fast", "Усмирить слишком быстрый куб"),
    by: "strefa-kostek",
    steps: [
      step("core", ["adheron-heavy"]),
      step(
        "pieces",
        ["compound-x"],
        t("2 drops", "2 капли"),
        t("Or use the next step instead.", "Либо вместо этого следующий шаг."),
      ),
      step(
        "tracks",
        ["fz-superhoney"],
        t("A trace, on the edge tracks", "Совсем чуть-чуть, на рельсы рёбер"),
      ),
    ],
    gives: t(
      "Resistance and fewer overshoots.",
      "Сопротивление и меньше перекрутов.",
    ),
    suits: t(
      "Solvers who overshoot and lock up.",
      "Тем, кто перекручивает слои и ловит заклинивания.",
    ),
    puzzles: ["333"],
    sources: [LUBE_GUIDE_PL],
  },
  {
    id: "quiet-and-soft",
    name: t("Quiet and soft", "Тихо и мягко"),
    by: "strefa-kostek",
    steps: [
      step(
        "core",
        ["lubicle-black"],
        undefined,
        t("Messy; read the instructions.", "Пачкает; прочтите инструкцию."),
      ),
      step("pieces", ["fz-calm", "silk", "fz-stealth"]),
    ],
    gives: t(
      "Less spring noise and a damped turn.",
      "Меньше звона пружин и приглушённый ход.",
    ),
    suits: t(
      "Solving at night or among people.",
      "Для сборки ночью или рядом с людьми.",
    ),
    puzzles: ["333"],
    sources: [LUBE_GUIDE_PL],
  },
  {
    id: "competition-boost",
    name: t("Before a competition", "Перед соревнованием"),
    by: "strefa-kostek",
    steps: [
      step(
        "pieces",
        ["dnm-37", "fz-rush"],
        t("1–2 drops", "1–2 капли"),
        t("1 to 3 days before the event.", "За 1–3 дня до старта."),
      ),
    ],
    gives: t(
      "A short-lived gain in speed.",
      "Прибавку скорости на короткое время.",
    ),
    suits: t("A cube that is already set up.", "Уже настроенному кубу."),
    puzzles: ["333"],
    sources: [LUBE_GUIDE_PL],
  },
  {
    id: "long-lasting",
    name: t("Set and forget", "Настроить надолго"),
    by: "strefa-kostek",
    steps: [
      step("core", ["cubicle-weight-5"]),
      step("pieces", ["dignitas", "pilube-red", "pilube-yellow"]),
    ],
    gives: t(
      "The same feel for a long time; no water-based lube to dry out.",
      "Одинаковый ход надолго: нет водной смазки, которая сохнет.",
    ),
    suits: t(
      "Solvers who do not like to re-lube.",
      "Тем, кто не любит часто смазывать.",
    ),
    puzzles: ["333"],
    sources: [LUBE_GUIDE_PL],
  },
  {
    id: "blend-between",
    name: t("Mix your own middle weight", "Своя средняя вязкость"),
    by: "strefa-kostek",
    steps: [
      step("pieces", ["adheron-heavy"], t("One part", "Одна часть")),
      step(
        "pieces",
        ["adheron-lite"],
        t("One part", "Одна часть"),
        t(
          "Equal parts come out nearer the thin one.",
          "Поровну получается ближе к жидкой.",
        ),
      ),
    ],
    gives: t(
      "A viscosity between two bottles.",
      "Вязкость между двумя флаконами.",
    ),
    suits: t(
      "People who like to tune by small steps.",
      "Тем, кто любит настраивать понемногу.",
    ),
    puzzles: [],
    sources: [LUBE_GUIDE_PL],
  },
  {
    id: "big-cube-rings",
    name: t("6x6 and 7x7", "6x6 и 7x7"),
    by: "strefa-kostek",
    steps: [
      step(
        "core",
        ["lubest-pro"],
        undefined,
        t("On the inner rings.", "На внутренние кольца."),
      ),
      step(
        "pieces",
        ["adheron-lite", "cubicle-weight-3"],
        t(
          "More than on a 3x3, in proportion to the size",
          "Больше, чем на 3x3, пропорционально размеру",
        ),
      ),
    ],
    gives: t(
      "Steady inner layers and easy outer turns.",
      "Устойчивые внутренние слои и лёгкие внешние повороты.",
    ),
    suits: t("Big-cube solvers.", "Сборщикам больших кубов."),
    puzzles: ["666", "777"],
    sources: [LUBE_GUIDE_PL],
  },
  {
    id: "lubix-clone",
    name: t("Lubix clone", "«Клон Lubix»"),
    by: "traxxas",
    steps: [
      step("core", ["traxxas-30k"], t("One part", "Одна часть")),
      step("core", ["traxxas-50k"], t("One part", "Одна часть")),
    ],
    gives: t(
      "A thick oil like the once popular Lubix, for less money.",
      "Густое масло, похожее на некогда популярный Lubix, но дешевле.",
    ),
    suits: t(
      "Cores, and readers curious about the history.",
      "Для крестовины и для тех, кому интересна история.",
    ),
    puzzles: [],
    sources: [LUBE_GUIDE_PL],
  },
  {
    id: "yoo-bundle",
    name: t("Yoo bundle", "Набор Yoo"),
    by: "cubicle",
    steps: [
      step(
        "pieces",
        ["cubicle-weight-5"],
        undefined,
        t("The base, for control.", "Основа, для контроля."),
      ),
      step("pieces", ["dignitas"]),
      step(
        "pieces",
        ["mystic"],
        undefined,
        t("Then speed and softness.", "Затем скорость и мягкость."),
      ),
      step("pieces", ["dnm-37"]),
    ],
    gives: t(
      "Control underneath, speed on top.",
      "Контроль снизу, скорость сверху.",
    ),
    suits: t(
      "Patient tuners. Several buyers used too much and had to clean the cube.",
      "Терпеливым. Несколько покупателей переборщили и мыли куб.",
    ),
    puzzles: ["333"],
    cubes: ["weilong-wrm-2021"],
    sources: [cubicle("the-yoo-lube-bundle", "The Yoo Lube Bundle")],
  },
  {
    id: "yoo-bundle-2",
    name: t("Yoo bundle II", "Набор Yoo II"),
    by: "cubicle",
    steps: [
      step("tracks", ["dignitas"]),
      step("pieces", ["gravitas"]),
      step("pieces", ["mystic"]),
      step("pieces", ["fz-stealth"]),
    ],
    gives: t(
      "Soft control without a water-based lube.",
      "Мягкий контроль без водной смазки.",
    ),
    suits: t(
      "Solvers who found the first bundle too sticky.",
      "Тем, кому первый набор показался липким.",
    ),
    puzzles: ["333"],
    sources: [
      found(
        "https://www.thecubicle.com/collections/collabs/products/the-yoo-lube-bundle-ii",
        "TheCubicle: the Yoo Lube Bundle II",
      ),
      found(
        "https://www.thecubicle.com/collections/cubicle/products/the-feryoocore-uv-3x3",
        "TheCubicle: the FerYooCore",
      ),
    ],
  },
  {
    id: "angstrom-setup",
    name: t("Angstrom set-up", "Настройка Angstrom"),
    by: "cubicle",
    steps: [
      step("core", ["lubicle-black"]),
      step("tracks", ["gravitas"]),
      step("pieces", ["dignitas"]),
      step("pieces", ["dnm-37"]),
    ],
    gives: t(
      "Control and an even turn for a long time.",
      "Контроль и ровный ход надолго.",
    ),
    suits: t(
      "Accurate solvers. On the V10 the shop pairs it with tension 1 and compression 1; one buyer went up to tension 3.",
      "Тем, кто крутит точно. На V10 магазин ставит натяжение 1 и сжатие 1; один покупатель поднял натяжение до 3.",
    ),
    puzzles: ["333"],
    cubes: ["weilong-v10"],
    sources: [
      cubicle("angstrom-weilong-wrm-v10-3x3-uv", "Angstrom WeiLong WRM V10"),
    ],
  },
  {
    id: "angstrom-4x4",
    name: t("Angstrom for 4x4", "Angstrom для 4x4"),
    by: "cubicle",
    steps: [
      step(
        "core",
        ["cubicle-weight-4"],
        undefined,
        t("On the inner parts.", "На внутренние детали."),
      ),
      step("tracks", ["gravitas"]),
      step("pieces", ["dignitas"]),
      step("pieces", ["dnm-37"]),
    ],
    gives: t(
      "Inner layers that hold still, outer ones that move.",
      "Внутренние слои стоят, внешние двигаются.",
    ),
    suits: t(
      "4x4 solvers whose inner layers slip.",
      "Сборщикам 4x4, у которых сползают внутренние слои.",
    ),
    puzzles: ["444"],
    cubes: ["yj-mgc-4x4"],
    sources: [cubicle("angstrom-mgc-4x4", "Angstrom MGC 4x4")],
  },
  {
    id: "celeritas-setup",
    name: t("Celeritas set-up", "Настройка Celeritas"),
    by: "cubicle",
    steps: [
      step(
        "core",
        ["lubicle-black"],
        undefined,
        t("Not on the MagLev GAN 12.", "Кроме MagLev-версии GAN 12."),
      ),
      step("pieces", ["gravitas"]),
      step(
        "pieces",
        ["celeritas"],
        undefined,
        t(
          "Part A, 2–3 solves, then part B.",
          "Часть A, 2–3 сборки, затем часть B.",
        ),
      ),
      step("pieces", ["dnm-37"]),
    ],
    gives: t("A quick glide.", "Быстрое скольжение."),
    suits: t(
      "Fast solvers who start from a clean cube.",
      "Быстрым сборщикам, которые начинают с чистого куба.",
    ),
    puzzles: ["333"],
    cubes: ["weilong-gts3-m", "weilong-wrm-2019", "gan-12"],
    sources: [
      cubicle("celeritas-weilong-gts3-m", "Celeritas WeiLong GTS3 M"),
      cubicle("celeritas-gan12-m-maglev-uv-3x3", "Celeritas GAN12"),
      cubicle("angstrom-research-celeritas", "Celeritas"),
    ],
  },
  {
    id: "fz-setup",
    name: t("FZ set-up", "Настройка FZ"),
    by: "cubicle",
    steps: [
      step("tracks", ["fz-calm"]),
      step("pieces", ["dignitas"]),
      step("pieces", ["fz-glide"]),
      step("pieces", ["fz-rush"]),
    ],
    gives: t(
      "Soft tracks and quick pieces.",
      "Мягкие рельсы и быстрые детали.",
    ),
    suits: t(
      "Solvers who want speed without a dry feel.",
      "Тем, кому нужна скорость без сухости.",
    ),
    puzzles: ["333"],
    cubes: ["weilong-v10", "gan-12"],
    sources: [
      cubicle("fz-weilong-wrm-v10-3x3", "FZ WeiLong WRM V10"),
      found(
        "https://www.thecubicle.com/collections/all-available/products/fz-gan12-m-maglev-matte-3x3",
        "TheCubicle: FZ GAN12",
      ),
    ],
  },
  {
    id: "max-setup",
    name: t("MAX set-up", "Настройка MAX"),
    by: "cubicle",
    steps: [
      step("core", ["max-command"]),
      step("pieces", ["max-command"]),
      step("pieces", ["max-fleet"]),
      step("pieces", ["dnm-37"]),
    ],
    gives: t(
      "Speed you set by the share of Fleet and Command.",
      "Скорость, которую задаёт доля Fleet и Command.",
    ),
    suits: t(
      "Solvers who like to tune by feel. It is a shop recipe, not Max Park's own set-up.",
      "Тем, кто любит подбирать на ощупь. Это рецепт магазина, а не настройка самого Макса Парка.",
    ),
    puzzles: ["222", "333"],
    cubes: ["gan-356-xs", "tornado-v2"],
    sources: [
      cubicle("max-gan356-xs", "MAX GAN 356 XS"),
      cubicle("max-tornado-v2-3x3", "MAX Tornado V2"),
    ],
  },
  {
    id: "top-speed-scs",
    name: t("Top speed", "Максимум скорости"),
    by: "speedcubeshop",
    steps: [
      step(
        "pieces",
        ["lunar"],
        t("A few of about 5 drops in all", "Несколько капель, всего около 5"),
      ),
      step("pieces", ["stardust"]),
    ],
    gives: t(
      "Speed that outlasts Stardust alone.",
      "Скорость, которая держится дольше, чем у одной Stardust.",
    ),
    suits: t("Solvers with accurate hands.", "Тем, у кого точные руки."),
    puzzles: [],
    sources: [LUBE_GUIDE_SCS],
  },
  {
    id: "speed-some-control-scs",
    name: t("Speed with some control", "Скорость с долей контроля"),
    by: "speedcubeshop",
    steps: [step("pieces", ["lunar"]), step("pieces", ["martian"])],
    gives: t(
      "A little calmer than Lunar alone.",
      "Чуть спокойнее, чем одна Lunar.",
    ),
    suits: t(
      "Most solvers, and big cubes.",
      "Большинству и для больших кубов.",
    ),
    puzzles: [],
    sources: [LUBE_GUIDE_SCS],
  },
  {
    id: "steady-scs",
    name: t("Steady", "Устойчиво"),
    by: "speedcubeshop",
    steps: [step("pieces", ["nebula"]), step("pieces", ["martian"])],
    gives: t("Slower, even turning.", "Более медленный ровный ход."),
    suits: t(
      "Solvers who want fewer lock-ups.",
      "Тем, кому нужно меньше заклиниваний.",
    ),
    puzzles: [],
    sources: [LUBE_GUIDE_SCS],
  },
  {
    id: "kewbz-speed",
    name: t("Kewbz speed", "Kewbz: скорость"),
    by: "kewbz",
    steps: [
      step("core", ["kewbz-dash"], DROP, NEAR_CORE),
      step("pieces", ["kewbz-blitz"], undefined, ON_EDGES),
    ],
    gives: t(
      "The fastest pair of the four lubes.",
      "Самая быстрая пара из четырёх смазок.",
    ),
    suits: t("Solvers who put speed first.", "Тем, кому важнее скорость."),
    puzzles: [],
    sources: [KEWBZ],
  },
  {
    id: "kewbz-quick-balance",
    name: t(
      "Kewbz balance, on the fast side",
      "Kewbz: баланс ближе к скорости",
    ),
    by: "kewbz",
    steps: [
      step("core", ["kewbz-swift"], DROP, NEAR_CORE),
      step("pieces", ["kewbz-blitz"], undefined, ON_EDGES),
    ],
    gives: t("Quick with some hold.", "Быстро, но с опорой."),
    suits: t("Most solvers.", "Большинству."),
    puzzles: [],
    sources: [KEWBZ],
  },
  {
    id: "kewbz-balance",
    name: t("Kewbz balance", "Kewbz: баланс"),
    by: "kewbz",
    steps: [
      step("core", ["kewbz-swift"], undefined, NEAR_CORE),
      step("pieces", ["kewbz-dash"], undefined, ON_EDGES),
    ],
    gives: t(
      "A little more control and softness than with Blitz.",
      "Чуть больше контроля и мягкости, чем с Blitz.",
    ),
    suits: t(
      "Solvers who find fast cubes nervous.",
      "Тем, кому быстрые кубы кажутся нервными.",
    ),
    puzzles: [],
    sources: [KEWBZ],
  },
  {
    id: "kewbz-two-ends",
    name: t(
      "Kewbz slow tracks, fast edges",
      "Kewbz: медленные рельсы, быстрые рёбра",
    ),
    by: "kewbz",
    steps: [
      step("tracks", ["kewbz-glide"], t("A little", "Немного")),
      step("pieces", ["kewbz-blitz"], undefined, ON_EDGES),
    ],
    gives: t(
      "Control from the tracks and speed from the edges.",
      "Контроль от рельсов и скорость от рёбер.",
    ),
    suits: t(
      "Quick solvers who overshoot.",
      "Быстрым сборщикам, которые перекручивают.",
    ),
    puzzles: [],
    sources: [KEWBZ],
  },
  {
    id: "gan-care",
    name: t("GAN routine care", "GAN: регулярный уход"),
    by: "gan",
    steps: [
      step(
        "pieces",
        ["gan-1"],
        t("A few drops", "Несколько капель"),
        t(
          "Do several solves, then add only if needed.",
          "Сделать несколько сборок и добавить только при нужде.",
        ),
      ),
    ],
    gives: t(
      "Less friction with the feel unchanged.",
      "Меньше трения, ход прежний.",
    ),
    suits: t(
      "Any 3x3 that turns well already. No.2 instead makes it faster, No.3 steadier.",
      "Любому кубу, который и так крутится хорошо. No.2 вместо неё ускорит, No.3 успокоит.",
    ),
    puzzles: [],
    sources: [LUBE_GUIDE_GAN],
  },
];
