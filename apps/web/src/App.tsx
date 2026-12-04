import { useCallback, useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import type { MeDTO } from '@parallel/shared';
import { ApiError, hasToken, post, setToken } from './lib/api';
import { refreshMe } from './lib/hooks';
import i18n, { setLanguage } from './lib/i18n';
import { bus, useStore } from './lib/store';
import { startParam, tg } from './lib/telegram';
import { GameCanvas } from './game/GameCanvas';
import { Btn, Spinner } from './ui/kit';
import { Hud } from './ui/Hud';
import { Minimap } from './ui/Minimap';
import { StreetLive } from './ui/StreetLive';
import { Tutorial } from './ui/Tutorial';
import { Nav } from './ui/Nav';
import { Toasts } from './ui/Toasts';
import { Sheets } from './screens/Sheets';
import { CreateCharacter } from './screens/CreateCharacter';

/** Known error codes (maintenance, network…) in the player's language; the server's text otherwise. */
const errText = (e: unknown) => (e instanceof ApiError && i18n.exists(`errors.${e.code}`) ? i18n.t(`errors.${e.code}`) : e instanceof Error ? e.message : String(e));

type Phase = 'boot' | 'login' | 'create' | 'play' | 'error';

function handleDeepLink(p: string | null) {
  if (!p) return;
  const s = useStore.getState();
  const m = /^(city|player|building|org|plot)_([A-Za-z0-9]+)$/.exec(p);
  if (m) {
    const [, kind, id] = m;
    if (kind === 'player') s.open({ kind: 'player', publicId: id! });
    else if (kind === 'building') s.open({ kind: 'building', id: Number(id) });
    else if (kind === 'plot') s.open({ kind: 'plot', id: Number(id) });
    else s.open({ kind: 'screen', screen: kind === 'city' ? 'city' : 'org', param: Number(id) });
    return;
  }
  if (['ranking', 'season', 'settings', 'championships'].includes(p)) s.open({ kind: 'screen', screen: p === 'ranking' ? 'rankings' : p });
}

export function App() {
  const { t } = useTranslation();
  const [phase, setPhase] = useState<Phase>('boot');
  const [err, setErr] = useState('');
  const me = useStore((s) => s.me);

  const enter = useCallback(async () => {
    try {
      const m: MeDTO = await refreshMe();
      if (m.settings?.language) setLanguage(m.settings.language);
      if (!m.profile) return setPhase('create');
      setPhase('play');
      handleDeepLink(startParam());
    } catch (e) {
      if (e instanceof ApiError && e.status === 401) return setPhase('login');
      setErr(errText(e));
      setPhase('error');
    }
  }, []);

  const login = useCallback(async () => {
    try {
      if (tg?.initData) {
        const r = await post<{ token: string }>('/auth/telegram', { initData: tg.initData });
        setToken(r.token);
        return enter();
      }
      if (hasToken()) return enter();
      setPhase('login');
    } catch (e) {
      setErr(errText(e));
      setPhase('error');
    }
  }, [enter]);

  useEffect(() => {
    void login();
  }, [login]);

  // Poll the player's state (energy, trips, notifications) — adaptive: slower when hidden.
  useEffect(() => {
    if (phase !== 'play') return;
    let timer: ReturnType<typeof setTimeout>;
    const tick = async () => {
      await refreshMe().catch(() => undefined);
      timer = setTimeout(tick, document.hidden ? 60_000 : 20_000);
    };
    timer = setTimeout(tick, 20_000);
    return () => clearTimeout(timer);
  }, [phase]);

  // When a trip ends, refresh immediately so location-bound actions unlock.
  useEffect(() => {
    if (!me?.trip) return;
    const ms = me.trip.arriveAt - Date.now() + 600;
    const id = setTimeout(() => void refreshMe(), Math.max(500, ms));
    return () => clearTimeout(id);
  }, [me?.trip]);

  const devLogin = async () => {
    const id = Number(localStorage.getItem('parallel.devId') ?? Math.floor(100000 + Math.random() * 900000));
    localStorage.setItem('parallel.devId', String(id));
    try {
      const r = await post<{ token: string }>('/auth/dev', { telegramId: id, firstName: 'Dev' });
      setToken(r.token);
      await enter();
    } catch (e) {
      setErr(errText(e));
      setPhase('error');
    }
  };

  if (phase === 'boot')
    return (
      <Splash>
        <Spinner />
        <p className="text-white/60">{t('app.loading')}</p>
      </Splash>
    );
  if (phase === 'login')
    return (
      <Splash>
        <p className="max-w-xs text-center text-white/70">{t('app.openInTelegram')}</p>
        {import.meta.env.DEV && <Btn onClick={devLogin}>{t('app.devLogin')}</Btn>}
      </Splash>
    );
  if (phase === 'error')
    return (
      <Splash>
        <p className="max-w-xs text-center text-coral">{err || t('errors.generic')}</p>
        <Btn onClick={() => void login()}>{t('app.retry')}</Btn>
      </Splash>
    );
  if (phase === 'create') return <CreateCharacter onDone={() => void enter()} />;
  return (
    <div className="relative h-full w-full overflow-hidden">
      <GameCanvas />
      <Hud />
      <Minimap />
      <StreetLive />
      <Sheets />
      <Nav />
      <Toasts />
      <Tutorial />
    </div>
  );
}

function Splash({ children }: { children: React.ReactNode }) {
  const { t } = useTranslation();
  return (
    <div className="flex h-full flex-col items-center justify-center gap-4 bg-[radial-gradient(circle_at_50%_28%,#312e81,#10141e_68%)] p-6">
      <div className="font-display bg-gradient-to-r from-[#a5b4fc] via-white to-cyan bg-clip-text text-4xl font-bold tracking-[0.22em] text-transparent">{t('app.name')}</div>
      <div className="-mt-3 text-sm font-semibold tracking-[0.3em] text-cyan uppercase">{t('app.slogan')}</div>
      {children}
    </div>
  );
}

export { bus };
