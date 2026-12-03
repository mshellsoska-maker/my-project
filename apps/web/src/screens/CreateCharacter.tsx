import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Dices } from 'lucide-react';
import { NAME_REGEX } from '@parallel/shared';
import { ApiError, post } from '../lib/api';
import { setLanguage } from '../lib/i18n';
import { Btn, Input } from '../ui/kit';
import { Editor, randomLook } from './Editor';

export function CreateCharacter({ onDone }: { onDone: () => void }) {
  const { t, i18n } = useTranslation();
  const [name, setName] = useState('');
  const [look, setLook] = useState(randomLook);
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  const valid = NAME_REGEX.test(name.trim());
  const submit = async () => {
    setBusy(true);
    setErr('');
    try {
      await post('/characters', { name: name.trim(), appearance: look, language: i18n.language === 'ru' ? 'ru' : 'en' }, true);
      onDone();
    } catch (e) {
      setErr(e instanceof ApiError ? (t(`errors.${e.code}`, { defaultValue: '' }) || e.message) : t('errors.generic'));
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className="scroll safe-top h-full bg-[radial-gradient(circle_at_50%_0%,#3730a3,#10141e_60%)] px-4 pb-10">
      <div className="mx-auto max-w-md">
        <div className="pt-6 text-center text-3xl font-black tracking-[0.25em]">PARALLEL</div>
        <div className="mb-4 text-center text-sm text-gold">{t('app.slogan')}</div>
        <h1 className="mb-3 text-xl font-bold">{t('create.title')}</h1>
        <label className="mb-1 block text-sm text-white/60">{t('create.name')}</label>
        <Input value={name} maxLength={20} placeholder={t('create.namePlaceholder')} onChange={(e) => setName(e.target.value)} />
        <div className="my-3 flex items-center gap-2">
          <span className="text-sm text-white/60">{t('create.language')}</span>
          {(['en', 'ru'] as const).map((l) => (
            <button key={l} onClick={() => setLanguage(l)} className={`rounded-full px-3 py-1 text-sm font-semibold ${i18n.language === l ? 'bg-accent' : 'bg-white/10'}`}>
              {l === 'en' ? 'English' : 'Русский'}
            </button>
          ))}
          <button className="ml-auto flex items-center gap-1 rounded-full bg-white/10 px-3 py-1 text-sm" onClick={() => setLook(randomLook())}>
            <Dices size={14} /> {t('common.random')}
          </button>
        </div>
        <Editor value={look} onChange={setLook} />
        {err && <p className="mb-2 text-sm text-coral">{err}</p>}
        <Btn tone="gold" className="w-full" disabled={!valid || busy} onClick={submit}>
          {t('create.start')}
        </Btn>
        <p className="mt-3 text-center text-xs text-white/40">{t('create.hint')}</p>
      </div>
    </div>
  );
}
