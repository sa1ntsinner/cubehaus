import { plural } from "../text";
import type { HardwareKind, LinkHealth, LinkStatus } from "./link";

export function hardwareWords(language: "en" | "ru") {
  return language === "ru"
    ? {
        input: "Устройство",
        inputs: {
          keys: "Клавиатура или экран",
          screen: "Экран",
          stackmat: "Stackmat (кабель)",
          bluetooth: "Bluetooth-таймер",
        },
        timer: "Подключение",
        connect: "Подключить",
        disconnect: "Отключить",
        getApp: "Установить",
        done: "Готово",
        back: "Настройки",
        title: { stackmat: "Stackmat", bluetooth: "Bluetooth-таймер" },
        plug: {
          stackmat: "Подключите кабель ко входу микрофона. Включите таймер.",
          bluetooth: "Включите таймер и держите его рядом.",
        },
        status: {
          off: "Не подключено",
          asking: "Ожидание разрешения…",
          listening: "Сигнала пока нет…",
          connected: "Подключено",
          lost: "Сигнал пропал",
          denied: "Нет доступа. Разрешите его в настройках",
          unsupported: "Этот браузер не работает с этим устройством.",
          needsApp:
            "На iPhone и iPad Bluetooth-таймеру нужно приложение cubehaus.",
          notChosen: "Таймер не выбран. Попробуйте ещё раз",
          noInput: "Микрофон не найден. Подключите кабель",
          busy: "Микрофон занят другой программой или не работает",
          failed: "Не удалось подключить. Попробуйте ещё раз",
        } satisfies Record<LinkStatus, string>,
        noMicrophoneApi: "Этот браузер не даёт доступа к микрофону.",
        searching: "Поиск таймера…",
        health: (
          packets: number,
          failures: number,
          polarity: LinkHealth["polarity"],
        ) =>
          `${packets} пак./с · Ошибки: ${failures} · ${{ normal: "прямая", inverted: "обратная", unknown: "неизвестная" }[polarity]} полярность`,
        microphone: "Микрофон",
        defaultMic: "Системный",
        mac: "Адрес QiYi",
        bluetoothUnavailable:
          "В этом браузере нет Bluetooth. Откройте Chrome или Edge.",
        test: "Запустите и остановите таймер один раз",
        heard: (time: string) => `Получено: ${time}`,
        lost: "Таймер отключился",
        capture: {
          title: "Запись сигнала",
          kind: "Источник",
          model: "Модель таймера",
          generation: "Поколение",
          mode: "Режим",
          back: "Таймер",
          unknown: "Неизвестно",
          pads: (pads: number) =>
            `${pads} ${plural(pads, "сенсор", "сенсора", "сенсоров")}`,
          wav: "Сохранить WAV (CC0)",
          saveFailed: "Не удалось сохранить файл",
          cable: "Кабель или адаптер",
          displayed: "Время на таймере",
          add: "Добавить",
          record: "Записать",
          stop: "Стоп",
          export: "Сохранить JSON (CC0)",
          seconds: (s: number) => `${s} с`,
        },
      }
    : {
        input: "Device",
        inputs: {
          keys: "Keyboard or screen",
          screen: "Screen",
          stackmat: "Stackmat (cable)",
          bluetooth: "Bluetooth timer",
        },
        timer: "Connection",
        connect: "Connect",
        disconnect: "Disconnect",
        getApp: "Get the app",
        done: "Done",
        back: "Settings",
        title: { stackmat: "Stackmat", bluetooth: "Bluetooth timer" },
        plug: {
          stackmat: "Plug the timer into the mic input. Switch it on.",
          bluetooth: "Switch the timer on and keep it close.",
        },
        status: {
          off: "Not connected",
          asking: "Waiting for permission…",
          listening: "No signal yet…",
          connected: "Connected",
          lost: "Signal lost",
          denied: "No access. Allow it in settings",
          unsupported: "This browser cannot use this device.",
          needsApp:
            "On iPhone and iPad a Bluetooth timer needs the cubehaus app.",
          notChosen: "No timer chosen. Try again",
          noInput: "No microphone found. Plug in the cable",
          busy: "The microphone is in use by another app or not working",
          failed: "Could not connect. Try again",
        } satisfies Record<LinkStatus, string>,
        noMicrophoneApi: "This browser gives no access to a microphone.",
        searching: "Looking for the timer…",
        health: (
          packets: number,
          failures: number,
          polarity: LinkHealth["polarity"],
        ) =>
          `${packets} packets/s · Errors: ${failures} · ${{ normal: "Normal", inverted: "Inverted", unknown: "Unknown" }[polarity]} polarity`,
        microphone: "Microphone",
        defaultMic: "System default",
        mac: "QiYi address",
        bluetoothUnavailable:
          "This browser has no Bluetooth. Open Chrome or Edge.",
        test: "Start and stop the timer once",
        heard: (time: string) => `Received: ${time}`,
        lost: "Timer disconnected",
        capture: {
          title: "Signal capture",
          kind: "Source",
          model: "Timer model",
          generation: "Generation",
          mode: "Mode",
          back: "Timer",
          unknown: "Unknown",
          pads: (pads: number) => `${pads} pads`,
          wav: "Save WAV (CC0)",
          saveFailed: "Could not save file",
          cable: "Cable or adapter",
          displayed: "Time on the timer",
          add: "Add",
          record: "Record",
          stop: "Stop",
          export: "Save JSON (CC0)",
          seconds: (s: number) => `${s} s`,
        },
      };
}

export type HardwareWords = ReturnType<typeof hardwareWords>;

/** The words for a link's status: a browser without microphone access says so as such. */
export function statusWord(
  words: HardwareWords,
  kind: HardwareKind,
  status: LinkStatus,
): string {
  return kind === "stackmat" && status === "unsupported"
    ? words.noMicrophoneApi
    : words.status[status];
}
export type { HardwareKind };
