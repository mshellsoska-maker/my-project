/**
 * Private text chat (16+ self-declared on both sides, DECISIONS.md #20). The server filters every message, enforces
 * limits and decides who may write; this screen only shows the result and the reason when a message is refused.
 */
import { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useQueryClient } from '@tanstack/react-query';
import { Flag, MessageCircle, SendHorizontal, ShieldAlert } from 'lucide-react';
import { CHAT_MAX_LEN, type ChatConversationDTO, type ChatMessageDTO, type ChatThreadDTO } from '@parallel/shared';
import { ApiError, api, get } from '../lib/api';
import { refreshMe, useAction, useApi } from '../lib/hooks';
import { useStore } from '../lib/store';
import { haptic } from '../lib/telegram';
import { Avatar, Btn, Card, Empty, Spinner } from '../ui/kit';

const time = (ms: number) => new Date(ms).toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' });
const dayTime = (ms: number) => {
  const d = new Date(ms);
  return d.toDateString() === new Date().toDateString() ? time(ms) : d.toLocaleDateString(undefined, { day: 'numeric', month: 'short' });
};

/** Text for a refused message, from the server's error code and details. */
function refusal(t: (k: string) => string, e: unknown): string {
  if (!(e instanceof ApiError)) return t('chat.err.generic');
  const d = (e.details ?? {}) as { reason?: string; who?: string; byYou?: boolean };
  switch (e.code) {
    case 'text_rejected':
    case 'chat_limit':
      return d.reason ? t(`chat.err.${d.reason}`) : t('chat.err.generic');
    case 'validation_error':
      return t('chat.err.length');
    case 'chat_age_required':
      return t(d.who === 'you' ? 'chat.err.age_you' : 'chat.err.age_them');
    case 'chat_blocked':
      return t(d.byYou ? 'chat.err.blocked_you' : 'chat.err.blocked');
    case 'restricted':
      return t('chat.err.restricted');
    case 'rate_limited':
      return t('chat.err.minute');
    default:
      return t('chat.err.generic');
  }
}

function PrivacyNote() {
  const { t } = useTranslation();
  return (
    <div className="mb-2 flex items-start gap-2 rounded-[12px] border border-gold/25 bg-gold/10 px-2.5 py-1.5 text-[11.5px] leading-snug text-gold">
      <ShieldAlert size={14} className="mt-px shrink-0" />
      <span>{t('chat.privacy')}</span>
    </div>
  );
}

/** Explains why chat is closed; only the viewer's own 16+ setting gets a button. */
function AgeGate({ self }: { self: boolean }) {
  const { t } = useTranslation();
  const open = useStore((s) => s.open);
  return (
    <Card className="text-center">
      <div className="mb-1 font-bold">{t('chat.ageTitle')}</div>
      <p className="mb-2 text-sm text-muted">{t(self ? 'chat.ageSelf' : 'chat.ageOther')}</p>
      <p className="mb-3 text-[11.5px] text-white/45">{t('chat.notVerified')}</p>
      {self && (
        <Btn small onClick={() => open({ kind: 'screen', screen: 'settings' })}>
          {t('chat.openSettings')}
        </Btn>
      )}
    </Card>
  );
}

// ---------------- Conversations list ----------------

export function ChatsScreen() {
  const { t } = useTranslation();
  const open = useStore((s) => s.open);
  const q = useApi<{ age16: boolean; items: ChatThreadDTO[] }>('/chat/threads', { refetchInterval: 15_000 });
  if (!q.data) return <Spinner />;
  if (!q.data.age16) return <AgeGate self />;
  return (
    <>
      <PrivacyNote />
      {q.data.items.length === 0 && <Empty>{t('chat.noChats')}</Empty>}
      {q.data.items.map((it) => (
        <Card key={it.peer.publicId} className="mb-2 flex items-center gap-3" onClick={() => open({ kind: 'screen', screen: 'chat', param: it.peer.publicId })}>
          <div className="w-10 shrink-0">{it.peer.appearance ? <Avatar look={it.peer.appearance} size={40} /> : <MessageCircle size={28} className="text-muted" />}</div>
          <div className="min-w-0 flex-1">
            <div className="flex items-baseline justify-between gap-2">
              <span className="truncate font-semibold">{it.peer.name}</span>
              {it.last && <span className="num shrink-0 text-[11px] text-white/40">{dayTime(it.last.at)}</span>}
            </div>
            <div className="flex items-center gap-2">
              <span className={`min-w-0 flex-1 truncate text-[13px] ${it.unread ? 'text-text' : 'text-muted'}`}>
                {it.last ? `${it.last.mine ? `${t('chat.you')}: ` : ''}${it.last.hidden ? t('chat.hidden') : it.last.text}` : ''}
              </span>
              {it.unread > 0 && <span className="num shrink-0 rounded-full bg-coral px-1.5 text-[11px] font-bold">{it.unread}</span>}
            </div>
          </div>
        </Card>
      ))}
    </>
  );
}

// ---------------- One conversation ----------------

export function ChatScreen({ param }: { param?: string | number }) {
  const { t } = useTranslation();
  const publicId = String(param ?? '');
  const path = `/chat/with/${publicId}`;
  const qc = useQueryClient();
  const open = useStore((s) => s.open);
  const q = useApi<ChatConversationDTO>(path, { refetchInterval: 5_000 });
  const [older, setOlder] = useState<ChatMessageDTO[]>([]);
  const [hasOlder, setHasOlder] = useState<boolean | null>(null);
  const [text, setText] = useState('');
  const [error, setError] = useState('');
  const [sending, setSending] = useState(false);
  const [picked, setPicked] = useState<number | null>(null);
  const [reporting, setReporting] = useState<number | null>(null);
  const endRef = useRef<HTMLDivElement>(null);
  const block = useAction('POST', `/friends/${publicId}/block`, { invalidate: [[path], [`/players/${publicId}`]], ok: t('chat.blocked') });
  const unblock = useAction('POST', `/friends/${publicId}/unblock`, { invalidate: [[path], [`/players/${publicId}`]], ok: '✓' });
  const d = q.data;
  const lastId = d?.messages.at(-1)?.id ?? 0;

  useEffect(() => {
    endRef.current?.scrollIntoView({ block: 'end' });
  }, [lastId]);
  // opening a conversation marks it read on the server: refresh the unread badge
  useEffect(() => {
    if (lastId) void refreshMe().catch(() => undefined);
  }, [lastId]);

  if (!d) return q.isError ? <Empty /> : <Spinner />;
  const ageClosed = d.reason === 'age_self' || d.reason === 'age_other';
  const messages = [...older.filter((m) => !d.messages.some((x) => x.id === m.id)), ...d.messages];
  const moreBefore = hasOlder ?? d.hasMore;

  const loadOlder = async () => {
    const first = messages[0];
    if (!first) return;
    const r = await get<ChatConversationDTO>(`${path}?before=${first.id}`).catch(() => null);
    if (!r) return;
    setOlder((o) => [...r.messages, ...o]);
    setHasOlder(r.hasMore);
  };

  const send = async () => {
    const body = text.trim();
    if (!body || sending) return;
    setSending(true);
    setError('');
    try {
      await api('POST', path, { text: body }, { idempotent: true });
      haptic.ok();
      setText('');
      await qc.invalidateQueries({ queryKey: [path] });
    } catch (e) {
      haptic.err();
      setError(refusal(t, e));
    } finally {
      setSending(false);
    }
  };

  return (
    <div className="flex h-full min-h-0 flex-col">
      <div className="mb-2 flex items-center gap-2.5">
        <button className="flex min-w-0 flex-1 items-center gap-2.5 text-left" onClick={() => open({ kind: 'player', publicId })}>
          <div className="shrink-0 overflow-hidden rounded-[12px] bg-gradient-to-b from-primary/35 to-transparent px-1 pt-0.5">{d.peer.appearance && <Avatar look={d.peer.appearance} size={40} />}</div>
          <div className="min-w-0">
            <div className="truncate font-bold">{d.peer.name}</div>
            <div className="text-[11.5px] text-muted">{t('common.lv', { n: d.peer.level })}</div>
          </div>
        </button>
        {d.reason === 'blocked_by_you' ? (
          <Btn small tone="ghost" disabled={unblock.isPending} onClick={() => unblock.mutate({} as never)}>
            {t('chat.unblock')}
          </Btn>
        ) : (
          <Btn small tone="ghost" disabled={block.isPending} onClick={() => window.confirm(t('chat.blockConfirm')) && block.mutate({} as never)}>
            {t('chat.block')}
          </Btn>
        )}
      </div>
      <PrivacyNote />
      {ageClosed ? (
        <AgeGate self={d.reason === 'age_self'} />
      ) : (
        <>
          <div className="scroll -mx-1 min-h-0 flex-1 px-1" aria-label="Messages">
            {moreBefore && (
              <button className="mx-auto mb-2 block rounded-full bg-white/8 px-3 py-1 text-xs text-muted" onClick={() => void loadOlder()}>
                {t('chat.loadOlder')}
              </button>
            )}
            {messages.length === 0 && <Empty>{t('chat.empty')}</Empty>}
            {messages.map((m) => (
              <div key={m.id} className={`mb-1.5 flex flex-col ${m.mine ? 'items-end' : 'items-start'}`}>
                <button
                  type="button"
                  disabled={m.mine || m.hidden}
                  onClick={() => setPicked(picked === m.id ? null : m.id)}
                  onContextMenu={(e) => (e.preventDefault(), !m.mine && setPicked(m.id))}
                  className={`max-w-[80%] rounded-[18px] px-3 py-1.5 text-left text-[14.5px] leading-snug whitespace-pre-wrap break-words ${
                    m.mine ? 'rounded-br-[6px] bg-gradient-to-b from-[#7577f5] to-primary-deep text-white' : 'rounded-bl-[6px] border border-white/[0.06] bg-surface2/90 text-text'
                  } ${m.hidden ? 'italic opacity-60' : ''}`}
                >
                  {m.hidden ? t('chat.hidden') : m.text}
                  <span className={`num ml-2 inline-block translate-y-0.5 text-[10px] ${m.mine ? 'text-white/60' : 'text-white/40'}`}>{time(m.at)}</span>
                </button>
                {picked === m.id && !m.mine && (
                  <button className="mt-1 inline-flex items-center gap-1 rounded-full bg-coral/15 px-2.5 py-1 text-[12px] font-semibold text-coral" onClick={() => (setReporting(m.id), setPicked(null))}>
                    <Flag size={12} /> {t('chat.report')}
                  </button>
                )}
              </div>
            ))}
            <div ref={endRef} />
          </div>
          {reporting !== null && <ReportPanel id={reporting} onClose={() => setReporting(null)} />}
          {d.canWrite ? (
            <div className="pt-2">
              {error && (
                <div role="alert" className="mb-1.5 rounded-[10px] bg-coral/15 px-2.5 py-1.5 text-[12.5px] text-coral">
                  {error}
                </div>
              )}
              <div className="flex items-end gap-2">
                <div className="relative min-w-0 flex-1">
                  <textarea
                    aria-label={t('chat.placeholder')}
                    rows={text.length > 60 || text.includes('\n') ? 3 : 1}
                    maxLength={CHAT_MAX_LEN}
                    value={text}
                    placeholder={t('chat.placeholder')}
                    onChange={(e) => (setText(e.target.value), error && setError(''))}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' && !e.shiftKey) {
                        e.preventDefault();
                        void send();
                      }
                    }}
                    className="block w-full resize-none rounded-[16px] border border-white/8 bg-bg/60 px-3 py-2 pr-14 text-[14.5px] outline-none focus:border-primary focus:ring-2 focus:ring-primary/40"
                  />
                  <span className={`num pointer-events-none absolute right-3 bottom-2 text-[10.5px] ${text.length >= CHAT_MAX_LEN - 20 ? 'text-coral' : 'text-white/35'}`}>
                    {text.length}/{CHAT_MAX_LEN}
                  </span>
                </div>
                <Btn className="!h-10 !w-11 !px-0" disabled={!text.trim() || sending} onClick={() => void send()}>
                  <SendHorizontal size={18} aria-label={t('chat.send')} />
                </Btn>
              </div>
            </div>
          ) : (
            <p className="pt-2 text-center text-sm text-muted">{t(d.reason === 'blocked_by_you' ? 'chat.blockedByYou' : d.reason === 'restricted' ? 'chat.restricted' : 'chat.unavailable')}</p>
          )}
        </>
      )}
    </div>
  );
}

function ReportPanel({ id, onClose }: { id: number; onClose: () => void }) {
  const { t } = useTranslation();
  const [reason, setReason] = useState<'harassment' | 'inappropriate' | 'fraud' | 'other'>('harassment');
  const [details, setDetails] = useState('');
  const send = useAction('POST', `/chat/messages/${id}/report`, { ok: t('chat.reportSent'), refreshMe: false });
  return (
    <Card className="mt-2">
      <div className="mb-2 flex items-center justify-between">
        <span className="text-sm font-bold">{t('chat.reportTitle')}</span>
        <button className="text-xs text-muted" onClick={onClose}>
          {t('common.cancel')}
        </button>
      </div>
      <div className="mb-2 flex flex-wrap gap-1.5">
        {(['harassment', 'inappropriate', 'fraud', 'other'] as const).map((r) => (
          <button key={r} onClick={() => setReason(r)} className={`rounded-full px-3 py-1 text-[12.5px] ${reason === r ? 'bg-coral text-white' : 'bg-white/10'}`}>
            {t(`chat.reasons.${r}`)}
          </button>
        ))}
      </div>
      <input value={details} maxLength={500} onChange={(e) => setDetails(e.target.value)} placeholder={t('chat.details')} className="mb-2 w-full rounded-[12px] border border-white/8 bg-bg/60 px-3 py-1.5 text-sm outline-none" />
      <Btn small tone="danger" className="w-full" disabled={send.isPending} onClick={() => send.mutate({ reason, details } as never, { onSuccess: onClose })}>
        {t('chat.report')}
      </Btn>
    </Card>
  );
}
