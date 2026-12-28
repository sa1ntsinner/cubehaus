import type {
  Drive,
  Feel,
  Goal,
  Kind,
  OwnCube,
  PlanStep,
  Pull,
  Setting,
  Shelf,
} from "@cubehaus/gear";
import { isSmart, maybeSmart, ownDrive } from "@cubehaus/gear";
import { gearTitles, type Page } from "./routes";

/** `8 of 12`, `8 → 9 of 12`. */
type Steps = (to: number, of: number | null, from?: number) => string;

export interface GearWords {
  title: string;
  page: Record<Page, string>;
  mine: string;
  shelf: Record<Shelf, string>;
  shelves: string;
  goal: Record<Goal, string>;
  goals: string;
  top: string;
  setUp: string;
  than: Record<"lighter" | "heavier", (cube: string) => string>;
  place: Record<PlanStep["place"], string>;
  or: string;
  inUse: string;
  /** Another lube of the kind, for a shop that does not have the bottle. */
  another(kinds: readonly Kind[], mixed: boolean): string;
  /** Said of a water-based lube: what of this cube it must not reach. */
  keepOff(own: OwnCube): string;
  steps: Steps;
  which: Record<"travel" | "force", string>;
  lubesFrom: string;
  /** Before the names of the lubes the shop behind the recipe makes itself. */
  house: string;
  /** Who published the set-ups of the third page. */
  sponsors: string;
  /** The prices' three shelves are our own reading. */
  prices: string;
  published(month: string): string;
  /** The page of a set-up does not say when it is from. */
  noDate: string;
  checked(month: string): string;
  numbersFrom: string;
  after: string;
  solver: string;
  itsCube: string;
  noLubes: string;
  noMagnets: string;
  neither: string;
  setting: Record<Setting["name"], string>;
  value: Record<Extract<Setting["value"], string>, string>;
  rods: Record<"white" | "green" | "blue", string>;
  field: {
    cube: string;
    drive: string;
    travel: string;
    force: string;
    feel: string;
    magnets: string;
    core: string;
    pieces: string;
  };
  choose: string;
  unset: string;
  drives: Record<Drive, string>;
  feels: Record<Feel, string>;
  pulls: Record<Pull, string>;
  forget: string;
  notKept: string;
  notRead: string;
  find: string;
  keepAs(name: string): string;
  none: string;
  keysOpen: string;
  keys: { pages: string; mine: string; list: string; back: string };
}

export const gearWords: Record<"en" | "ru", GearWords> = {
  en: {
    title: gearTitles.en.title,
    page: { buy: "What to buy", setup: "Set-up", pros: "Top solvers" },
    mine: gearTitles.en.mine,
    shelf: {
      budget: "Budget",
      middle: "Middle",
      flagship: "Flagship",
      smart: "Smart",
    },
    shelves: "Kind of cube",
    goal: {
      balance: "Balance",
      speed: "Speed",
      control: "Control",
      quiet: "Quiet",
    },
    goals: "What the cube should do",
    top: "You already have a flagship. Try another set-up first.",
    setUp: "Set it up",
    than: {
      lighter: (cube) => `Lighter than your ${cube}.`,
      heavier: (cube) => `Heavier than your ${cube}.`,
    },
    place: {
      pieces: "Pieces",
      tracks: "Tracks",
      core: "Core",
      hardware: "Screws",
      tension: "Tension",
      magnets: "Magnets",
    },
    or: " or ",
    inUse: "in your cube now",
    another: (kinds, mixed) => {
      if (mixed) return `Or a ${kinds[0]} silicone.`;
      if (kinds[0] === "water") return "Or another water-based lube.";
      if (kinds[0] === "sticky") return "Or another thick, sticky lube.";
      const how = kinds.filter((kind) => kind !== "silicone").join(" or ");
      return kinds.length > 1
        ? `Or another silicone, ${how}.`
        : `Or another ${how ? `${how} ` : ""}silicone.`;
    },
    keepOff: (own) => {
      const springs = ownDrive(own) !== "maglev";
      if (isSmart(own))
        return `Keep it off the ${springs ? "springs, screws" : "screws"} and electronics.`;
      const off = `Keep it off the ${springs ? "springs and " : ""}screws.`;
      return maybeSmart(own)
        ? `${off} On a smart cube, off the electronics too.`
        : off;
    },
    steps: (to, of, from) =>
      `${from && from !== to ? `${from} → ` : ""}${to}${of ? ` of ${of}` : ""}`,
    which: { travel: "Centre travel", force: "Tension" },
    lubesFrom: "Lubes from",
    house: "The shop's own lubes:",
    sponsors: "From GAN and shops that work with these solvers.",
    prices: "The price classes are ours.",
    published: (month) => `Published: ${month}.`,
    noDate: "No date on its page.",
    checked: (month) => `Checked ${month}.`,
    numbersFrom: "Numbers from",
    after: "Judge it after twenty solves.",
    solver: "Solver",
    itsCube: "Cube",
    noLubes: "The lubes are not named.",
    noMagnets: "The magnets are not given.",
    neither: "Neither lubes nor magnets are given.",
    setting: {
      tension: "Tension",
      compression: "Compression",
      "centre-travel": "Centre travel",
      maglev: "MagLev strength",
      elasticity: "Elasticity",
      magnets: "Magnets",
      "corner-rods": "Corners",
      "edge-rods": "Edges",
      "light-blue-nut": "Light blue nut",
      "clear-nut": "Clear nut",
    },
    value: {
      loose: "loose",
      "slightly-loose": "slightly loose",
      moderate: "medium",
      tightest: "tightest",
      light: "weak",
      medium: "medium",
      strong: "strong",
      default: "as sold",
      white: "white rods",
      green: "green rods",
      blue: "blue rods",
      fitted: "with rods",
      none: "without rods",
    },
    rods: {
      blue: "blue rods, weak",
      white: "white rods, medium",
      green: "green rods, strong",
    },
    field: {
      cube: "Cube",
      drive: "Springs or MagLev",
      travel: "Centre travel",
      force: "Tension",
      feel: "Tension",
      magnets: "Magnets",
      core: "Lube in the core",
      pieces: "Lube on the pieces",
    },
    choose: "Choose",
    unset: "Not set",
    drives: { springs: "Springs", maglev: "MagLev" },
    feels: { loose: "Loose", medium: "Medium", tight: "Tight" },
    pulls: { weak: "Weak", medium: "Medium", strong: "Strong" },
    forget: "Clear",
    notKept: "Your cube could not be saved.",
    notRead: "Your cube could not be read. Reload the page.",
    find: "Find",
    keepAs: (name) => `Use “${name}”`,
    none: "Nothing found",
    keysOpen: "Keys",
    keys: {
      pages: "What to buy, Set-up, Top solvers",
      mine: "My cube",
      list: "The keys of this screen",
      back: "Back",
    },
  },
  ru: {
    title: gearTitles.ru.title,
    page: { buy: "Что купить", setup: "Настройка", pros: "Как у топов" },
    mine: gearTitles.ru.mine,
    shelf: {
      budget: "Бюджетный",
      middle: "Средний",
      flagship: "Флагман",
      smart: "Смарт",
    },
    shelves: "Какой куб",
    goal: {
      balance: "Баланс",
      speed: "Скорость",
      control: "Контроль",
      quiet: "Тишина",
    },
    goals: "Каким должен быть куб",
    top: "У вас уже флагман. Сначала попробуйте другую настройку.",
    setUp: "Настроить",
    than: {
      lighter: (cube) => `Легче вашего ${cube}.`,
      heavier: (cube) => `Тяжелее вашего ${cube}.`,
    },
    place: {
      pieces: "Детали",
      tracks: "Рельсы",
      core: "Крестовина",
      hardware: "Винты",
      tension: "Натяжение",
      magnets: "Магниты",
    },
    or: " или ",
    inUse: "уже в вашем кубе",
    another: (kinds, mixed) => {
      if (mixed && kinds[0] === "medium") return "Или силикон средней густоты.";
      if (kinds[0] === "water") return "Или другая смазка на водной основе.";
      if (kinds[0] === "sticky") return "Или другая густая липкая смазка.";
      const how = kinds.map(
        (kind) =>
          ({ thin: "жидкий", medium: "средней густоты", thick: "густой" })[
            kind as string
          ],
      );
      if (kinds.length > 1)
        return `Или другой силикон, ${how.filter(Boolean).join(" или ")}.`;
      return kinds[0] === "medium"
        ? "Или другой силикон средней густоты."
        : `Или другой ${how[0] ? `${how[0]} ` : ""}силикон.`;
    },
    keepOff: (own) => {
      const springs = ownDrive(own) !== "maglev";
      if (isSmart(own))
        return `Не лейте на ${springs ? "пружины, винты" : "винты"} и электронику.`;
      const off = `Не лейте на ${springs ? "пружины и " : ""}винты.`;
      return maybeSmart(own) ? `${off} На смарт-кубе и на электронику.` : off;
    },
    steps: (to, of, from) =>
      `${from && from !== to ? `${from} → ` : ""}${to}${of ? ` из ${of}` : ""}`,
    which: { travel: "Ход центров", force: "Натяжение" },
    lubesFrom: "Смазки с сайта",
    house: "Собственные смазки магазина:",
    sponsors: "Данные GAN и магазинов, которые работают с этими спидкуберами.",
    prices: "По цене кубы разделили мы.",
    published: (month) => `Опубликовано: ${month}.`,
    noDate: "Даты на странице нет.",
    checked: (month) => `Проверено: ${month}.`,
    numbersFrom: "Числа с сайта",
    after: "Оцените настройку после двадцати сборок.",
    solver: "Спидкубер",
    itsCube: "Куб",
    noLubes: "Смазки не названы.",
    noMagnets: "Магниты не указаны.",
    neither: "Смазки и магниты не указаны.",
    setting: {
      tension: "Натяжение",
      compression: "Сжатие",
      "centre-travel": "Ход центров",
      maglev: "Сила MagLev",
      elasticity: "Упругость",
      magnets: "Магниты",
      "corner-rods": "Углы",
      "edge-rods": "Рёбра",
      "light-blue-nut": "Голубая гайка",
      "clear-nut": "Прозрачная гайка",
    },
    value: {
      loose: "свободно",
      "slightly-loose": "чуть свободно",
      moderate: "средне",
      tightest: "до упора",
      light: "слабые",
      medium: "средние",
      strong: "сильные",
      default: "как с завода",
      white: "белые стержни",
      green: "зелёные стержни",
      blue: "синие стержни",
      fitted: "со стержнями",
      none: "без стержней",
    },
    rods: {
      blue: "синие стержни, слабые",
      white: "белые стержни, средние",
      green: "зелёные стержни, сильные",
    },
    field: {
      cube: "Куб",
      drive: "Пружины или MagLev",
      travel: "Ход центров",
      force: "Натяжение",
      feel: "Натяжение",
      magnets: "Магниты",
      core: "Смазка в крестовине",
      pieces: "Смазка на деталях",
    },
    choose: "Выбрать",
    unset: "Не указано",
    drives: { springs: "Пружины", maglev: "MagLev" },
    feels: { loose: "Слабое", medium: "Среднее", tight: "Тугое" },
    pulls: { weak: "Слабые", medium: "Средние", strong: "Сильные" },
    forget: "Очистить",
    notKept: "Не удалось сохранить ваш куб.",
    notRead: "Не удалось прочитать ваш куб. Перезагрузите страницу.",
    find: "Найти",
    keepAs: (name) => `Указать «${name}»`,
    none: "Ничего не найдено",
    keysOpen: "Клавиши",
    keys: {
      pages: "Что купить, Настройка, Как у топов",
      mine: "Мой куб",
      list: "Клавиши этого экрана",
      back: "Назад",
    },
  },
};
