import { useEffect, useState } from 'react';

import { db } from '../lib/data';
import { detectPlatform, initPlatform, type UpdateInfo } from '../platform';

const HOUR = 60 * 60 * 1000;

/**
 * Apps nativos: avisa quando há versão nova. No desktop instala e reinicia; no Android já está
 * baixada e vale ao reabrir, ou é um APK para baixar. Nunca interrompe sozinho (o músico pode estar
 * no palco).
 */
export function UpdateNotice() {
  const [update, setUpdate] = useState<UpdateInfo | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (detectPlatform() === 'web') return;
    // a tela apareceu e o banco abriu: as telas novas, se houver, estão boas
    const ready = Promise.all([initPlatform(), db.open()]).then(([p]) => p.ready?.());
    let last = 0;
    const check = () => {
      last = Date.now();
      // com o banco quebrado, a versão nova pode ser o conserto
      void ready
        .catch(() => undefined)
        .then(initPlatform)
        .then((p) => p.checkForUpdate())
        .then((u) => u && setUpdate(u))
        .catch(() => undefined);
    };
    const t = setTimeout(check, 5000);
    // no celular o app fica dias aberto em segundo plano
    const onVisible = () => {
      if (document.visibilityState === 'visible' && last && Date.now() - last > HOUR) check();
    };
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      clearTimeout(t);
      document.removeEventListener('visibilitychange', onVisible);
    };
  }, []);

  if (!update) return null;
  return (
    <div
      role="status"
      className="app-notice fixed inset-x-4 bottom-[calc(4.5rem+env(safe-area-inset-bottom))] z-50 mx-auto flex max-w-md items-center gap-3 rounded-xl border border-border bg-surface p-3 text-sm shadow-lg md:bottom-4"
    >
      <span className="flex-1">
        Versão {update.version}{' '}
        {update.ready ? 'pronta. Ela entra quando você reabrir o app.' : 'disponível.'}
      </span>
      <button
        type="button"
        disabled={busy}
        className="min-h-10 rounded-lg bg-accent px-3 font-medium text-accent-contrast"
        onClick={async () => {
          if (update.install) {
            setBusy(true);
            // solta o banco para as telas novas o abrirem
            if (update.ready) db.close();
            await update.install();
          } else if (update.url) {
            window.location.href = update.url;
          }
        }}
      >
        {busy
          ? 'Atualizando…'
          : update.ready
            ? 'Usar agora'
            : update.install
              ? 'Atualizar e reiniciar'
              : 'Baixar'}
      </button>
      <button type="button" className="min-h-10 px-2 text-muted" onClick={() => setUpdate(null)}>
        Depois
      </button>
    </div>
  );
}
