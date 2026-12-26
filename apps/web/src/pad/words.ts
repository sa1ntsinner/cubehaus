export function padWords(language: "en" | "ru") {
  return language === "ru"
    ? {
        title: "Телефон как кнопка",
        connect: "Подключить",
        disconnect: "Отключить",
        connected: "Подключено",
        connecting: "Подключение…",
        dropped: "Связь прервалась. Переподключение…",
        away: "Компьютер не на связи. Ждём его…",
        phoneAway: "Телефон отключился",
        ended: "Отключено",
        codeEnded:
          "Этот код больше не действует. Новый код есть на компьютере.",
        codeUnknown: "Такого кода нет. Проверьте код на компьютере.",
        codeTaken: "Этот код уже используется на другом телефоне.",
        endedByComputer:
          "Компьютер завершил подключение. Введите новый код, чтобы подключиться снова.",
        left: "Отключено. Введите код, чтобы подключиться снова.",
        otherCode: "Другой код",
        code: "Код с компьютера",
        noAnswer: "Нет ответа. Проверьте интернет и код.",
        retry: "Ещё раз",
        back: "Таймер",
        running: "Сборка",
        waiting: "Откройте таймер на компьютере",
        language: "English",
      }
    : {
        title: "Phone as a button",
        connect: "Connect",
        disconnect: "Disconnect",
        connected: "Connected",
        connecting: "Connecting…",
        dropped: "Connection lost. Reconnecting…",
        away: "The computer is not connected. Waiting for it…",
        phoneAway: "The phone disconnected",
        ended: "Disconnected",
        codeEnded: "This code has expired. The computer has a new one.",
        codeUnknown: "No computer has this code. Check it on the computer.",
        codeTaken: "This code is in use on another phone.",
        endedByComputer:
          "The computer ended the connection. Enter a new code to connect again.",
        left: "Disconnected. Enter a code to connect again.",
        otherCode: "Another code",
        code: "Code from the computer",
        noAnswer: "No answer. Check the internet and the code.",
        retry: "Try again",
        back: "Timer",
        running: "Solving",
        waiting: "Open the timer on the computer",
        language: "Русский",
      };
}
