import {
  cubicle,
  cuboss,
  found,
  gan,
  LUBE_CHART_CUBOSS,
  LUBE_GUIDE_CUBICLE,
  LUBE_GUIDE_GAN,
  LUBE_GUIDE_PL,
  LUBE_GUIDE_SCS,
  page,
  scs,
  t,
} from "../source";
import type { Brand } from "../types";

export const BRANDS: readonly Brand[] = [
  {
    id: "gan",
    name: "GAN",
    country: "CN",
    makes: ["cubes", "lubes"],
    note: t(
      "Light cubes with numbered settings; also smart cubes.",
      "Лёгкие кубы с нумерованными настройками; есть и умные кубы.",
    ),
    sources: [
      found("https://en.wikipedia.org/wiki/Gancube", "Wikipedia: Gancube"),
      LUBE_GUIDE_GAN,
    ],
  },
  {
    id: "swift-block",
    name: "Swift Block",
    makes: ["cubes"],
    note: t("GAN's cheaper line.", "Более дешёвая линейка GAN."),
    sources: [gan("speed-cubing-cube-swift-3x3", "Swift Block 3x3")],
  },
  {
    id: "monster-go",
    name: "MonsterGO",
    makes: ["cubes"],
    note: t("Budget cubes.", "Бюджетные кубы."),
    sources: [cubicle("monstergo-3x3-magnetic", "MonsterGO 3x3")],
  },
  {
    id: "moyu",
    name: "MoYu",
    makes: ["cubes", "lubes"],
    note: t(
      "WeiLong is its main 3x3 line; the RS line costs less.",
      "WeiLong: основная линейка 3x3; линейка RS дешевле.",
    ),
    sources: [
      cubicle("moyu-weilong-v11-3x3-magnetic", "MoYu WeiLong V11"),
      cubicle("moyu-lube-v1-5ml", "MoYu Lube V1"),
    ],
  },
  {
    id: "mfjs",
    name: "MoFang JiaoShi",
    makes: ["cubes"],
    note: t(
      "The classroom line of MoYu: MeiLong and MF3RS.",
      "Учебная линейка MoYu: MeiLong и MF3RS.",
    ),
    sources: [cubicle("mofang-jiaoshi-mf3rs2", "MF3RS2")],
  },
  {
    id: "yj",
    name: "YJ",
    makes: ["cubes"],
    note: t(
      "Known for the MGC line, from 2x2 to 7x7 and Square-1.",
      "Известна линейкой MGC: от 2x2 до 7x7 и Square-1.",
    ),
    sources: [cubicle("yj-mgc", "YJ MGC")],
  },
  {
    id: "qiyi",
    name: "QiYi",
    makes: ["cubes", "lubes"],
    note: t(
      "A wide range from beginner cubes to the M Pro line; also sold as MoFangGe.",
      "Широкий ряд от кубов для новичков до линейки M Pro; продаётся и как MoFangGe.",
    ),
    sources: [
      cubicle("qiyi-m-pro-3x3", "QiYi M Pro"),
      cubicle("qiyi-lube-m-1", "QiYi M-1 lube"),
    ],
  },
  {
    id: "valk",
    name: "The Valk",
    makes: ["cubes"],
    note: t(
      "Cubes QiYi made together with Mats Valk.",
      "Кубы, которые QiYi сделала вместе с Матсом Валком.",
    ),
    sources: [
      found("https://en.wikipedia.org/wiki/Mats_Valk", "Wikipedia: Mats Valk"),
      cubicle("valk-3", "Valk 3"),
    ],
  },
  {
    id: "x-man",
    name: "X-Man Design",
    makes: ["cubes", "lubes"],
    note: t(
      "QiYi's top line: Tornado, Bell, Volt, Wingy.",
      "Старшая линейка QiYi: Tornado, Bell, Volt, Wingy.",
    ),
    sources: [cubicle("x-man-tornado-v5-3x3-flagship", "X-Man Tornado V5")],
  },
  {
    id: "dayan",
    name: "DaYan",
    makes: ["cubes", "lubes"],
    note: t(
      "3x3 cubes in several sizes and the Megaminx V2 and Pro+.",
      "Кубы 3x3 нескольких размеров, мегаминксы V2 и Pro+.",
    ),
    sources: [
      cubicle("dayan-guhong-v3-m", "DaYan GuHong V3 M"),
      cubicle("dayan-damping-lube", "DaYan Damping Lube"),
    ],
  },
  {
    id: "yuxin",
    name: "YuXin",
    makes: ["cubes"],
    note: t(
      "The Little Magic line for a small budget, and the Hays 7x7.",
      "Линейка Little Magic для небольшого бюджета и 7x7 Hays.",
    ),
    sources: [
      cubicle("yuxin-little-magic-3x3-v2-m", "YuXin Little Magic 3x3 V2 M"),
    ],
  },
  {
    id: "shengshou",
    name: "ShengShou",
    makes: ["cubes"],
    note: t(
      "Budget cubes and magnetic clocks.",
      "Бюджетные кубы и магнитные часы.",
    ),
    sources: [cubicle("shengshou-mr-m-3x3", "ShengShou Mr. M 3x3")],
  },
  {
    id: "diansheng",
    name: "DianSheng",
    makes: ["cubes"],
    note: t(
      "The Solar 3x3 line and magnetic big cubes.",
      "Линейка 3x3 Solar и магнитные большие кубы.",
    ),
    sources: [
      scs("diansheng-solar-s3m-2022-3x3-magnetic", "DianSheng Solar S3M 2022"),
    ],
  },
  {
    id: "cyclone-boys",
    name: "Cyclone Boys",
    makes: ["cubes"],
    note: t("Budget cubes.", "Бюджетные кубы."),
    sources: [cubicle("cyclone-boys-feijue-3x3-m", "Cyclone Boys FeiJue")],
  },
  {
    id: "fangshi",
    name: "FangShi",
    makes: ["cubes"],
    note: t("Known for the ShuangRen.", "Известна кубом ShuangRen."),
    sources: [cubicle("fangshi-shuangren", "FangShi ShuangRen")],
  },
  {
    id: "vin",
    name: "VIN Cube",
    makes: ["cubes"],
    note: t(
      "A 4x4 that carries on from the YJ MGC 4x4.",
      "Куб 4x4, продолжающий YJ MGC 4x4.",
    ),
    sources: [cuboss("vin-cube-4x4-v2-m/", "Vin Cube 4x4 V2 M")],
  },
  {
    id: "rubiks",
    name: "Rubik's",
    makes: ["cubes"],
    note: t(
      "The original brand, now with magnetic speed versions.",
      "Исходная марка, теперь и с магнитными скоростными версиями.",
    ),
    sources: [cubicle("rubiks-speed-magnetic-3x3", "Rubik's Speed Magnetic")],
  },
  {
    id: "gocube",
    name: "GoCube",
    makes: ["cubes"],
    note: t(
      "Smart cubes for learning with an app.",
      "Умные кубы для обучения с приложением.",
    ),
    sources: [
      found("https://basilio.dev/cubing/reviews.html", "Bas's cube reviews"),
    ],
  },
  {
    id: "cubicle",
    name: "TheCubicle",
    country: "US",
    makes: ["lubes"],
    note: t(
      "A New York shop with the widest range of its own lubes: Silicone, Lubicle, Cubicle Labs, Angstrom, MAX and FZ.",
      "Магазин из Нью-Йорка с самым широким рядом своих смазок: Silicone, Lubicle, Cubicle Labs, Angstrom, MAX и FZ.",
    ),
    sources: [LUBE_GUIDE_CUBICLE],
  },
  {
    id: "speedcubeshop",
    name: "SpeedCubeShop",
    country: "US",
    makes: ["lubes"],
    note: t(
      "A shop that makes the Cosmic and Speed Lube lines and rates them itself.",
      "Магазин, который делает линейки Cosmic и Speed Lube и сам их оценивает.",
    ),
    sources: [LUBE_GUIDE_SCS],
  },
  {
    id: "cuboss",
    name: "Cuboss",
    makes: ["lubes"],
    note: t(
      "A shop with silicone lubes in six stated viscosities.",
      "Магазин с силиконовыми смазками шести вязкостей.",
    ),
    sources: [LUBE_CHART_CUBOSS],
  },
  {
    id: "cubelelo",
    name: "Cubelelo",
    country: "IN",
    makes: ["lubes"],
    note: t(
      "An Indian shop with a five-weight standard line and a premium line.",
      "Индийский магазин: обычная линейка из пяти вязкостей и премиальная.",
    ),
    sources: [
      found(
        "https://www.cubelelo.com/collections/cubelelo-cube-lubricants",
        "Cubelelo: lubricants",
      ),
    ],
  },
  {
    id: "kewbz",
    name: "KewbzUK",
    country: "GB",
    makes: ["lubes"],
    note: t(
      "A British shop with four silicone lubes meant to be combined.",
      "Британский магазин: четыре силиконовые смазки, рассчитанные на сочетания.",
    ),
    sources: [
      page(
        "https://kewbz.co.uk/blogs/lubing-guides/kewbzuk-lube-combinations",
        "KewbzUK: lube combinations",
      ),
    ],
  },
  {
    id: "strefa-kostek",
    name: "Strefa Kostek",
    country: "PL",
    makes: ["lubes"],
    note: t(
      "A Polish shop behind LUBEST and Adheron.",
      "Польский магазин, делает LUBEST и Adheron.",
    ),
    sources: [LUBE_GUIDE_PL],
  },
  {
    id: "halcube",
    name: "Halcube",
    country: "PL",
    makes: ["lubes"],
    note: t("The maker of Peres.", "Производитель Peres."),
    sources: [
      cubicle("peres-lube", "Peres Lube"),
      found(
        "https://speedcubing.org/collections/halcube-pl-lubes",
        "Speedcubing.org: Halcube.pl lubes",
      ),
    ],
  },
  {
    id: "speedcubing-org",
    name: "Speedcubing.org",
    country: "GB",
    makes: ["lubes"],
    note: t(
      "A British shop that sells Turbo Sauce.",
      "Британский магазин, продаёт Turbo Sauce.",
    ),
    sources: [
      found(
        "https://speedcubing.org/products/turbo-sauce-silicone-speedcube-lubricant-10ml",
        "Speedcubing.org: Turbo Sauce",
      ),
    ],
  },
  {
    id: "picube",
    name: "PiCube",
    country: "CN",
    makes: ["lubes"],
    note: t(
      "A Chinese shop with the colour-coded PiLube line.",
      "Китайский магазин с линейкой PiLube, где смазки различают по цвету.",
    ),
    sources: [
      found(
        "https://www.picubeshop.com/products/pilube-blue",
        "PiCube: PiLube Blue",
      ),
    ],
  },
  {
    id: "maru",
    name: "Maru",
    makes: ["lubes"],
    note: t(
      "Water-based lube and thick axis oils.",
      "Водная смазка и густые масла для крестовины.",
    ),
    sources: [cubicle("maru-lube", "Maru Lube")],
  },
  {
    id: "z-cube",
    name: "Z-Cube",
    makes: ["lubes"],
    note: t(
      "Z-Lube and its Alpha, Beta and Gamma versions.",
      "Z-Lube и её версии Alpha, Beta и Gamma.",
    ),
    sources: [LUBE_GUIDE_PL],
  },
  {
    id: "moretry",
    name: "MoreTry",
    makes: ["lubes"],
    note: t(
      "Three numbered lubes: faster, smoother, slower.",
      "Три смазки по номерам: быстрее, мягче, медленнее.",
    ),
    sources: [LUBE_GUIDE_PL],
  },
  {
    id: "ccc",
    name: "Cut Corner Cubes",
    country: "RU",
    makes: ["lubes"],
    note: t(
      "A Russian shop with its own silicone lube in two viscosities.",
      "Российский магазин со своей силиконовой смазкой двух вязкостей.",
    ),
    sources: [
      found(
        "https://cccstore.ru/catalog/aksessuary/ccc-lube-low-5ml/",
        "CCCSTORE: low-viscosity lube",
      ),
    ],
  },
  {
    id: "traxxas",
    name: "Traxxas",
    makes: ["lubes"],
    note: t(
      "Differential oils for model cars; cubers use them in cores.",
      "Масла для дифференциалов радиоуправляемых машин; кубисты кладут их в крестовину.",
    ),
    sources: [cubicle("traxxas-50k-diff-oil", "Traxxas 50K")],
  },
  {
    id: "lubix",
    name: "Lubix",
    makes: ["lubes"],
    note: t(
      "The best-known cube lube of about 2009 to 2012.",
      "Самая известная смазка примерно 2009–2012 годов.",
    ),
    sources: [LUBE_GUIDE_PL],
  },
  {
    id: "az",
    name: "AZ",
    makes: ["lubes"],
    note: t(
      "Silicone oil sold to cubers by the Japanese shop tribox.",
      "Силиконовое масло, которое продаёт кубистам японский магазин tribox.",
    ),
    sources: [
      found(
        "https://store.tribox.com/products/detail.php?product_id=1499",
        "tribox: AZ silicone oil 50000",
      ),
    ],
  },
  {
    id: "richards",
    name: "Richard's",
    makes: ["lubes"],
    note: t(
      "Thin silicone oils sold in the Philippines.",
      "Жидкие силиконовые масла, продаются на Филиппинах.",
    ),
    sources: [
      found(
        "https://www.lazada.com.ph/products/richards-speedcube-lube-silicone-oil-30ml-speed-cube-lubricant-i15574243527-s133921436858.html",
        "Lazada: Richard's speedcube lube",
      ),
    ],
  },
];
