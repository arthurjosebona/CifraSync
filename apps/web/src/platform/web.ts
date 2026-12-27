import { REMINDER, type Platform, type Reminders } from './types';

let wakeLock: WakeLockSentinel | null = null;
let wantAwake = false;

async function acquire() {
  try {
    if ('wakeLock' in navigator && document.visibilityState === 'visible') {
      wakeLock = await navigator.wakeLock.request('screen');
      wakeLock.addEventListener('release', () => {
        wakeLock = null;
      });
    }
  } catch {
    // sem suporte ou negado (ex.: economia de bateria): segue sem travar a tela
  }
}

// o navegador solta a trava quando a aba fica oculta; reabre ao voltar
if (typeof document !== 'undefined') {
  document.addEventListener('visibilitychange', () => {
    if (wantAwake && !wakeLock && document.visibilityState === 'visible') void acquire();
  });
}

const TOKEN_KEY = 'cifrasync:token';

function pickFiles(accept: string[], multiple: boolean): Promise<File[]> {
  return new Promise((resolve) => {
    const input = document.createElement('input');
    input.type = 'file';
    input.multiple = multiple;
    input.accept = accept.join(',');
    input.onchange = () => resolve([...(input.files ?? [])]);
    input.oncancel = () => resolve([]);
    input.click();
  });
}

let timer: ReturnType<typeof setTimeout> | undefined;

/** Sem servidor de push: só avisa com o app aberto. */
const reminders: Reminders = {
  background: false,
  allow: async () => (await Notification.requestPermission()) === 'granted',
  async schedule(times, onOpen) {
    clearTimeout(timer);
    const [next, ...rest] = times;
    if (!next || Notification.permission !== 'granted') return;
    // o relógio do navegador não conta mais de 24 dias; o app reagenda todo dia
    const wait = Math.min(next.getTime() - Date.now(), 24 * 60 * 60 * 1000);
    timer = setTimeout(() => {
      if (Date.now() < next.getTime()) return void reminders.schedule(times, onOpen);
      void show(onOpen);
      void reminders.schedule(rest, onOpen);
    }, wait);
  },
};

async function show(onOpen: () => void) {
  const options = { body: REMINDER.body, icon: '/icon.svg', tag: 'treino' };
  try {
    const n = new Notification(REMINDER.title, options);
    n.onclick = () => {
      window.focus();
      onOpen();
    };
  } catch {
    // Chrome no Android só aceita pelo service worker
    const sw = await navigator.serviceWorker?.getRegistration();
    await sw?.showNotification(REMINDER.title, options).catch(() => undefined);
  }
}

export const webPlatform: Platform = {
  kind: 'web',
  ...(typeof window !== 'undefined' && 'Notification' in window ? { reminders } : {}),
  async keepAwake(on) {
    wantAwake = on;
    if (on) await acquire();
    else {
      await wakeLock?.release().catch(() => undefined);
      wakeLock = null;
    }
  },
  async setFullscreen(on) {
    try {
      if (on && !document.fullscreenElement) await document.documentElement.requestFullscreen();
      if (!on && document.fullscreenElement) await document.exitFullscreen();
    } catch {
      // tela cheia pode ser recusada (iOS, iframes): o palco funciona mesmo assim
    }
  },
  isFullscreen: () => !!document.fullscreenElement,
  tokenStore: {
    async get() {
      try {
        return localStorage.getItem(TOKEN_KEY);
      } catch {
        return null;
      }
    },
    async set(token) {
      try {
        if (token) localStorage.setItem(TOKEN_KEY, token);
        else localStorage.removeItem(TOKEN_KEY);
      } catch {
        // armazenamento indisponível: a sessão vale só enquanto a página estiver aberta
      }
    },
  },
  async saveFile(name, data) {
    const url = URL.createObjectURL(data);
    const a = document.createElement('a');
    a.href = url;
    a.download = name;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  },
  openFile: async (accept) => (await pickFiles(accept, false))[0] ?? null,
  openFiles: (accept) => pickFiles(accept, true),
  async checkForUpdate() {
    // na web o service worker cuida da atualização (UpdatePrompt)
    return null;
  },
};
