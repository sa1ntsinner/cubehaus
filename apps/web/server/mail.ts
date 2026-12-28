/**
 * The mails that carry a link: what they say and how they are set. Plain on purpose: the
 * text in the reader's own type and colours (no ground and no text colour of ours, so it
 * reads in a light and in a dark mailbox), one button that is an ordinary link, no picture,
 * nothing loaded from anywhere. The text part says the same with the link written out.
 */

export type MailLanguage = "en" | "ru";

/** How long a link works, in seconds; the mail says it. */
export const linkSeconds = { verify: 86400, reset: 1800 } as const;

/** Who a mail is from, as a mailbox shows it. */
export const mailFrom = "cubehaus <no-reply@cubehaus.app>";

/**
 * The app's language, which the request names; without it (an older app) the one the
 * browser asks for, and English when it asks for neither.
 */
export function mailLanguage(
  accept: string | null,
  asked?: unknown,
): MailLanguage {
  if (asked === "en" || asked === "ru") return asked;
  const wanted = (accept ?? "")
    .split(",")
    .map((part) => {
      const [tag = "", ...rest] = part.trim().toLowerCase().split(";");
      const q = rest.find((each) => each.trim().startsWith("q="));
      return {
        tag: tag.split("-")[0],
        q: q ? Number(q.trim().slice(2)) || 0 : 1,
      };
    })
    .filter(({ tag, q }) => q > 0 && (tag === "en" || tag === "ru"))
    .sort((a, b) => b.q - a.q)[0];
  return wanted?.tag === "ru" ? "ru" : "en";
}

function ruUnit(n: number, one: string, few: string, many: string) {
  const tens = n % 100;
  if (tens > 10 && tens < 20) return many;
  return n % 10 === 1 ? one : n % 10 > 1 && n % 10 < 5 ? few : many;
}
/** 30 minutes, 24 hours: how long a link works. */
function lasting(minutes: number, language: MailLanguage) {
  const hours = minutes / 60;
  if (language === "ru")
    return minutes < 60
      ? `${minutes} ${ruUnit(minutes, "минуты", "минут", "минут")}`
      : `${hours} ${ruUnit(hours, "часа", "часов", "часов")}`;
  return minutes < 60
    ? `${minutes} ${minutes === 1 ? "minute" : "minutes"}`
    : `${hours} ${hours === 1 ? "hour" : "hours"}`;
}

const words = {
  en: {
    verify: {
      subject: "Verify your email for cubehaus",
      lead: "This address was used to sign up for cubehaus. Verify it to finish.",
      button: "Finish sign-up",
      other: "If it was not you, ignore this email.",
    },
    reset: {
      subject: "Set a new cubehaus password",
      lead: "You asked to set a new password for your cubehaus account.",
      button: "Set a new password",
      other:
        "If it was not you, ignore this email. Your password stays as it is.",
    },
    works: (time: string) => `The link works once, for ${time}.`,
  },
  ru: {
    verify: {
      subject: "Подтвердите почту для cubehaus",
      lead: "Этот адрес указали при регистрации в cubehaus. Подтвердите его, чтобы закончить регистрацию.",
      button: "Закончить регистрацию",
      other: "Если это были не вы, просто удалите письмо.",
    },
    reset: {
      subject: "Новый пароль cubehaus",
      lead: "Вы попросили задать новый пароль аккаунта cubehaus.",
      button: "Задать новый пароль",
      other:
        "Если это были не вы, просто удалите письмо. Пароль останется прежним.",
    },
    works: (time: string) => `Ссылка сработает один раз, в течение ${time}.`,
  },
};

const escaped = (text: string) =>
  text
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");

const type =
  "font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif";

/** The subject and both parts of a mail with one link in it. */
export function linkMail({
  purpose,
  link,
  language,
  minutes,
  more = [],
}: {
  purpose: "verify" | "reset";
  link: string;
  language: MailLanguage;
  /** How long the link works. */
  minutes: number;
  /** Further paragraphs, before the last. */
  more?: readonly string[];
}): { subject: string; text: string; html: string } {
  const all = words[language];
  const { subject, lead, button, other } = all[purpose];
  const after = [all.works(lasting(minutes, language)), ...more, other];
  const p = (text: string, style = "margin:0 0 16px") =>
    `<p style="${style}">${escaped(text)}</p>`;
  const html = `<!doctype html>
<html lang="${language}">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width">
<meta name="color-scheme" content="light dark">
<meta name="supported-color-schemes" content="light dark">
<title>${escaped(subject)}</title>
</head>
<body style="margin:0;padding:0">
<div style="box-sizing:border-box;max-width:480px;padding:32px 24px;${type};font-size:16px;line-height:24px">
<p style="margin:0 0 24px;font-size:18px;font-weight:600">cubehaus</p>
${p(lead, "margin:0 0 24px")}
<p style="margin:0 0 24px"><a href="${escaped(link)}" style="display:inline-block;padding:12px 20px;border-radius:12px;background-color:#0b7a40;color:#ffffff;font-weight:600;text-decoration:none">${escaped(button)}</a></p>
${after.map((text) => p(text)).join("\n")}
</div>
</body>
</html>`;
  return {
    subject,
    text: [lead, link, ...after, "cubehaus"].join("\n\n"),
    html,
  };
}
