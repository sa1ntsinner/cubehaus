/** The words of the profile, People and the streak, in English and Russian. */
export function socialWords(language: "en" | "ru") {
  const ru = language === "ru";
  const monthDay = (seconds: number) =>
    new Date(seconds * 1000).toLocaleDateString(ru ? "ru-RU" : "en-GB", {
      day: "numeric",
      month: "long",
    });
  const errors: Record<string, string> = ru
    ? {
        handle_form: "От 3 до 20 знаков: a–z, 0–9 и _",
        handle_reserved: "Этот ник занят",
        handle_taken: "Этот ник занят",
        handle_refused: "Этот ник нельзя использовать",
        handle_needed: "Сначала выберите ник",
        name_form: "До 40 знаков, без ссылок",
        name_refused: "Это имя нельзя использовать",
        photo_form: "Это фото не подошло. Выберите другое",
        photo_type: "Это фото не подошло. Выберите другое",
        photo_size: "Это фото не подошло. Выберите другое",
        follow_limit: "Больше подписок добавить нельзя",
        try_later: "Слишком много попыток. Попробуйте позже",
        offline: "Нет сети",
        signed_out: "Войдите в аккаунт",
        not_found: "Нет публичного профиля с таким ником",
        server_error: "Не получилось. Попробуйте ещё раз",
      }
    : {
        handle_form: "3 to 20 characters: a–z, 0–9 and _",
        handle_reserved: "This handle is taken",
        handle_taken: "This handle is taken",
        handle_refused: "This handle can’t be used",
        handle_needed: "Choose a handle first",
        name_form: "Up to 40 characters, no links",
        name_refused: "This name can’t be used",
        photo_form: "That photo didn’t work. Choose another",
        photo_type: "That photo didn’t work. Choose another",
        photo_size: "That photo didn’t work. Choose another",
        follow_limit: "You can’t follow more people",
        try_later: "Too many attempts. Try again later",
        offline: "No connection",
        signed_out: "Sign in first",
        not_found: "No public profile with this handle",
        server_error: "That didn’t work. Try again",
      };
  return {
    title: ru ? "Профиль" : "Profile",
    edit: ru ? "Изменить" : "Edit",
    people: ru ? "Люди" : "People",
    copyLink: ru ? "Копировать ссылку" : "Copy link",
    shareLink: ru ? "Поделиться" : "Share",
    copied: ru ? "Скопировано" : "Copied",
    private: ru ? "Виден только вам" : "Only you see this",
    signIn: ru ? "Войти, чтобы делиться профилем" : "Sign in to share",
    signInFollow: ru ? "Войти, чтобы подписываться" : "Sign in to follow",
    hidden: ru
      ? "Профиль скрыт администратором."
      : "This profile was hidden by the administrator.",
    name: ru ? "Имя" : "Name",
    handle: ru ? "Ник" : "Handle",
    choosePhoto: ru ? "Выбрать фото" : "Choose photo",
    changePhoto: ru ? "Сменить фото" : "Change photo",
    removePhoto: ru ? "Убрать фото" : "Remove photo",
    public: ru ? "Публичный профиль" : "Public profile",
    times: ru ? "Показывать мои результаты" : "Show my times",
    save: ru ? "Сохранить" : "Save",
    saved: ru ? "Сохранено" : "Saved",
    cancel: ru ? "Отмена" : "Cancel",
    again: ru ? "Ещё раз" : "Try again",
    reading: ru ? "Загрузка…" : "Loading…",
    unread: ru ? "Не получилось загрузить" : "This could not be loaded",
    back: ru ? "Назад" : "Back",
    handleWait: (seconds: number) =>
      ru
        ? `Ник можно сменить снова ${monthDay(seconds)}`
        : `The handle can be changed again on ${monthDay(seconds)}`,
    publicTitle: ru
      ? "Сделать профиль публичным?"
      : "Make your profile public?",
    publicBody: ru
      ? "Все, у кого есть ссылка, увидят ваши имя, фото, ник, WCA ID, серию дней, дни тренировок и достижения. Почта и способы входа не показываются никогда."
      : "Anyone with the link will see your name, photo, handle, WCA ID, streak, practice days and achievements. Your email and sign-in methods are never shown.",
    publicRule: ru
      ? "Оскорбительные, непристойные и разжигающие ненависть имена и фото, а также попытки выдать себя за другого не допускаются: такой профиль скрывается."
      : "Names and photos that are offensive, sexual or hateful, or that pass you off as someone else, are not allowed: such a profile is hidden.",
    rules: ru ? "Правила" : "Rules",
    makePublic: ru ? "Сделать публичным" : "Make public",
    crop: ru ? "Фото профиля" : "Profile photo",
    zoom: ru ? "Масштаб" : "Zoom",
    usePhoto: ru ? "Готово" : "Use photo",
    handlePlaceholder: ru ? "ник" : "handle",
    follow: ru ? "Подписаться" : "Follow",
    unfollow: ru ? "Отписаться" : "Unfollow",
    report: ru ? "Пожаловаться" : "Report",
    block: ru ? "Заблокировать" : "Block",
    unblock: ru ? "Разблокировать" : "Unblock",
    blocked: ru ? "Заблокированные" : "Blocked",
    reasons: {
      photo: ru ? "Фото" : "Photo",
      name: ru ? "Имя" : "Name",
      impersonation: ru
        ? "Выдаёт себя за другого"
        : "Pretends to be someone else",
      other: ru ? "Другое" : "Other",
    } as Record<string, string>,
    reason: ru ? "Причина" : "Reason",
    note: ru ? "Что не так (необязательно)" : "What is wrong (optional)",
    send: ru ? "Отправить" : "Send",
    reported: ru ? "Жалоба отправлена" : "Report sent",
    missing: ru ? "Такого профиля нет" : "No such profile",
    newAchievement: (name: string) => (ru ? `Новое: ${name}` : `New: ${name}`),
    earned: (date: string) => (ru ? `Получено ${date}` : `Earned ${date}`),
    error: (code: string) => errors[code] ?? errors.server_error ?? "",
  };
}

export type SocialWords = ReturnType<typeof socialWords>;
