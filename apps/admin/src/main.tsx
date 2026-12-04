/**
 * PARALLEL admin panel. Authorization is entirely server-side (role → areas); the UI only hides what the
 * server would refuse. Sign-in: send /admin to the bot and paste the one-time code (dev builds also offer
 * a local dev login that the server refuses in production).
 */
import { StrictMode, useCallback, useEffect, useState, type ReactNode } from 'react';
import { createRoot } from 'react-dom/client';
import './index.css';

const BASE = (import.meta.env.VITE_API_BASE as string | undefined) ?? '/api/v1';
const TOKEN_KEY = 'parallel.admin.token';

class HttpError extends Error {
  constructor(
    public status: number,
    message: string,
  ) {
    super(message);
  }
}

async function call<T>(method: string, path: string, body?: unknown): Promise<T> {
  const token = sessionStorage.getItem(TOKEN_KEY);
  const r = await fetch(`${BASE}${path}`, {
    method,
    headers: { 'content-type': 'application/json', ...(token ? { authorization: `Bearer ${token}` } : {}), ...(method !== 'GET' ? { 'idempotency-key': crypto.randomUUID() } : {}) },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const data = (await r.json().catch(() => ({}))) as { error?: { message?: string } };
  if (!r.ok) throw new HttpError(r.status, data.error?.message ?? r.statusText);
  return data as T;
}

type Row = Record<string, unknown>;

function useGet<T>(path: string | null) {
  const [data, setData] = useState<T | null>(null);
  const [err, setErr] = useState('');
  const [n, setN] = useState(0);
  useEffect(() => {
    if (!path) return;
    let live = true;
    call<T>('GET', path)
      .then((d) => live && (setData(d), setErr('')))
      .catch((e: Error) => live && setErr(e.message));
    return () => {
      live = false;
    };
  }, [path, n]);
  return { data, err, reload: () => setN((x) => x + 1) };
}

// ---------------- UI atoms ----------------

const Btn = ({ children, onClick, tone = 'base', disabled }: { children: ReactNode; onClick?: () => void; tone?: 'base' | 'danger' | 'ok'; disabled?: boolean }) => (
  <button
    disabled={disabled}
    onClick={onClick}
    className={`rounded-md px-2.5 py-1 text-sm font-semibold disabled:opacity-40 ${tone === 'danger' ? 'bg-rose-600 hover:bg-rose-500' : tone === 'ok' ? 'bg-emerald-600 hover:bg-emerald-500' : 'bg-violet-600 hover:bg-violet-500'}`}
  >
    {children}
  </button>
);

const Box = ({ title, children, right }: { title: string; children: ReactNode; right?: ReactNode }) => (
  <section className="mb-4 rounded-xl border border-white/10 bg-white/[0.03] p-4">
    <div className="mb-3 flex items-center justify-between">
      <h2 className="font-bold">{title}</h2>
      {right}
    </div>
    {children}
  </section>
);

const fmtVal = (v: unknown): string => {
  if (v === null || v === undefined) return '—';
  if (typeof v === 'number' && v > 1_500_000_000_000 && v < 4_000_000_000_000) return new Date(v).toISOString().replace('T', ' ').slice(0, 16);
  if (typeof v === 'object') return JSON.stringify(v);
  return String(v);
};

function Table({ rows, cols, actions }: { rows: Row[]; cols?: string[]; actions?: (r: Row) => ReactNode }) {
  if (!rows.length) return <p className="text-sm text-slate-500">No rows.</p>;
  const keys = cols ?? Object.keys(rows[0]!);
  return (
    <div className="overflow-x-auto">
      <table>
        <thead>
          <tr>
            {keys.map((k) => (
              <th key={k}>{k}</th>
            ))}
            {actions && <th />}
          </tr>
        </thead>
        <tbody>
          {rows.map((r, i) => (
            <tr key={i}>
              {keys.map((k) => (
                <td key={k} className="max-w-[28rem] truncate" title={fmtVal(r[k])}>
                  {fmtVal(r[k])}
                </td>
              ))}
              {actions && <td className="whitespace-nowrap">{actions(r)}</td>}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

const inputCls = 'rounded-md bg-white/10 px-2 py-1 text-sm outline-none focus:ring-2 focus:ring-violet-500';

/** Runs a mutation with an explicit confirmation and reports the result. */
function useMutate(onDone?: () => void) {
  const [msg, setMsg] = useState('');
  const run = useCallback(
    async (method: string, path: string, body: unknown, confirmText?: string) => {
      if (confirmText && !window.confirm(confirmText)) return;
      try {
        await call(method, path, body);
        setMsg(`✓ ${method} ${path}`);
        onDone?.();
      } catch (e) {
        setMsg(`✗ ${(e as Error).message}`);
      }
    },
    [onDone],
  );
  return { run, msg };
}

// ---------------- Sections ----------------

function Overview() {
  const { data, err } = useGet<Row>('/admin/overview');
  if (err) return <p className="text-rose-400">{err}</p>;
  if (!data) return <p>Loading…</p>;
  const eco = data.economy as Row;
  const cards: [string, unknown][] = [
    ['Players', data.players],
    ['DAU', data.dau],
    ['MAU', data.mau],
    ['Open reports', data.openReports],
    ['Open appeals', data.openAppeals],
    ['Rewards in review', data.rewardsInReview],
    ['PC issued', eco.issued],
    ['PC burned', eco.burned],
    ['PC in escrow', eco.escrow],
    ['PC circulating', eco.circulating],
  ];
  return (
    <>
      <div className="mb-4 grid grid-cols-2 gap-3 md:grid-cols-5">
        {cards.map(([k, v]) => (
          <div key={k} className="rounded-xl bg-white/[0.04] p-3">
            <div className="text-xs text-slate-400">{k}</div>
            <div className="text-xl font-black">{fmtVal(v)}</div>
          </div>
        ))}
      </div>
      <Box title="Feature flags">
        <Table rows={Object.entries(data.flags as Row).map(([flag, on]) => ({ flag, on }))} />
      </Box>
      <Box title="Usage today">
        <Table rows={data.usageToday as Row[]} />
      </Box>
      <Box title="Stars sales (30 days)">
        <Table rows={[data.sales30d as Row]} />
      </Box>
    </>
  );
}

/** Owner-only grants ("накрутка"): PC from MINT via the ledger, items, level, energy. Audited; the player leaves this month's F2P ranking. */
function GrantForm({ target, onDone }: { target?: string; onDone?: () => void }) {
  const [pid, setPid] = useState(target ?? '');
  const [pc, setPc] = useState('');
  const [level, setLevel] = useState('');
  const [mats, setMats] = useState('');
  const [items, setItems] = useState('');
  const [energy, setEnergy] = useState(false);
  const [reason, setReason] = useState('');
  const m = useMutate(onDone);
  const num = (v: string) => (v ? Number(v) : undefined);
  const parsedItems = items
    .split(/[,\s]+/)
    .filter(Boolean)
    .map((x) => {
      const [id, q] = x.split(':');
      return { id: id ?? '', qty: Number(q ?? 1) || 1 };
    });
  const body = { pc: num(pc), level: num(level), allMaterials: num(mats), items: parsedItems.length ? parsedItems : undefined, energy: energy ? 'full' : undefined, reason };
  const ready = pid.trim() && reason.trim().length >= 3 && (pc || level || mats || parsedItems.length || energy);
  const digits = (set: (v: string) => void) => (e: { target: { value: string } }) => set(e.target.value.replace(/\D/g, ''));
  return (
    <div className="space-y-2">
      <div className="flex flex-wrap items-center gap-2">
        {!target && <input className={`${inputCls} w-36`} placeholder="player public id" value={pid} onChange={(e) => setPid(e.target.value.trim())} />}
        <input className={`${inputCls} w-28`} placeholder="PC" value={pc} onChange={digits(setPc)} />
        <input className={`${inputCls} w-24`} placeholder="level ≥" value={level} onChange={digits(setLevel)} />
        <input className={`${inputCls} w-36`} placeholder="each material ×" value={mats} onChange={digits(setMats)} />
        <label className="flex items-center gap-1 text-sm">
          <input type="checkbox" checked={energy} onChange={(e) => setEnergy(e.target.checked)} /> full energy
        </label>
      </div>
      <input className={`${inputCls} w-full`} placeholder="items: wood:50, bread:10" value={items} onChange={(e) => setItems(e.target.value)} />
      <div className="flex items-center gap-2">
        <input className={`${inputCls} flex-1`} placeholder="reason (required, audited)" value={reason} onChange={(e) => setReason(e.target.value)} />
        <Btn tone="ok" disabled={!ready} onClick={() => void m.run('POST', `/admin/players/${pid.trim()}/grant`, body, `Grant to ${pid}? It is audited and removes the player from this month's F2P ranking.`)}>
          Grant
        </Btn>
      </div>
      <p className="text-xs text-slate-400">{m.msg}</p>
    </div>
  );
}

/** Quick test grants to the owner's own character. */
function Grants({ publicId }: { publicId: string | null }) {
  const m = useMutate();
  const self = (label: string, body: Row) => (
    <Btn disabled={!publicId} onClick={() => void m.run('POST', `/admin/players/${publicId}/grant`, { ...body, reason: `owner self-test: ${label}` })}>
      {label}
    </Btn>
  );
  return (
    <>
      <Box title="Me (testing)">
        {publicId ? <p className="mb-2 text-xs text-slate-400">Your character: {publicId}. Self-grants are audited and take you out of this month&apos;s F2P ranking.</p> : <p className="mb-2 text-xs text-amber-300">Create a character in the game first.</p>}
        <div className="flex flex-wrap gap-2">
          {self('+10 000 PC', { pc: 10_000 })}
          {self('+100 000 PC', { pc: 100_000 })}
          {self('+1 000 000 PC', { pc: 1_000_000 })}
          {self('Level 10', { level: 10 })}
          {self('Level 20', { level: 20 })}
          {self('Level 50', { level: 50 })}
          {self('Full energy', { energy: 'full' })}
          {self('All materials ×100', { allMaterials: 100 })}
        </div>
        <p className="mt-2 text-xs text-slate-400">{m.msg}</p>
      </Box>
      <Box title="Grant to a player">
        <GrantForm />
      </Box>
    </>
  );
}

function PlayerDetail({ id, onBack, role }: { id: string; onBack: () => void; role: string }) {
  const { data, err, reload } = useGet<Record<string, Row[] | Row>>(`/admin/players/${id}`);
  const [action, setAction] = useState('warn');
  const [reason, setReason] = useState('');
  const [hours, setHours] = useState('');
  const [newName, setNewName] = useState('');
  const [staffRole, setStaffRole] = useState('');
  const m = useMutate(reload);
  if (err) return <p className="text-rose-400">{err}</p>;
  if (!data) return <p>Loading…</p>;
  return (
    <>
      <button className="mb-3 text-sm text-violet-400" onClick={onBack}>
        ← back
      </button>
      <Box title={`Player ${id}`}>
        <Table rows={[{ ...(data.profile as Row), ...(data.user as Row) }]} />
      </Box>
      <Box title="Moderate">
        <div className="flex flex-wrap items-center gap-2">
          <select className={inputCls} value={action} onChange={(e) => setAction(e.target.value)}>
            {['warn', 'restrict', 'ban', 'unban', 'rename', 'flag_ranking', 'clear_flag'].map((a) => (
              <option key={a} className="bg-slate-900">
                {a}
              </option>
            ))}
          </select>
          <input className={inputCls} placeholder="reason (required)" value={reason} onChange={(e) => setReason(e.target.value)} />
          {(action === 'restrict' || action === 'ban') && <input className={`${inputCls} w-24`} placeholder="hours" value={hours} onChange={(e) => setHours(e.target.value.replace(/\D/g, ''))} />}
          {action === 'rename' && <input className={inputCls} placeholder="new name" value={newName} onChange={(e) => setNewName(e.target.value)} />}
          <Btn
            tone="danger"
            disabled={reason.trim().length < 3}
            onClick={() => void m.run('POST', `/admin/players/${id}/moderate`, { action, reason, ...(hours ? { hours: Number(hours) } : {}), ...(newName ? { newName } : {}) }, `${action} ${id}?`)}
          >
            Apply
          </Btn>
        </div>
        <div className="mt-3 flex items-center gap-2">
          <select className={inputCls} value={staffRole} onChange={(e) => setStaffRole(e.target.value)}>
            <option value="" className="bg-slate-900">
              no staff role
            </option>
            {['admin', 'moderator', 'economy'].map((r) => (
              <option key={r} className="bg-slate-900">
                {r}
              </option>
            ))}
          </select>
          <Btn onClick={() => void m.run('PUT', `/admin/roles/${id}`, { role: staffRole || null }, 'Change staff role? (owner only)')}>Set role</Btn>
        </div>
        <p className="mt-2 text-xs text-slate-400">{m.msg}</p>
      </Box>
      {role === 'owner' && (
        <Box title="Grant (owner)">
          <GrantForm target={id} onDone={reload} />
        </Box>
      )}
      <Box title="Moderation history">
        <Table rows={data.moderation as Row[]} />
      </Box>
      <Box title="Reports against">
        <Table rows={data.reports as Row[]} />
      </Box>
      <Box title="Inventory">
        <Table rows={data.inventory as Row[]} />
      </Box>
      <Box title="Ledger (latest)">
        <Table rows={data.ledger as Row[]} />
      </Box>
    </>
  );
}

function Players({ role }: { role: string }) {
  const [q, setQ] = useState('');
  const [query, setQuery] = useState('');
  const [sel, setSel] = useState<string | null>(null);
  const { data } = useGet<{ items: Row[] }>(`/admin/players?q=${encodeURIComponent(query)}`);
  if (sel) return <PlayerDetail id={sel} role={role} onBack={() => setSel(null)} />;
  return (
    <Box
      title="Players"
      right={
        <form
          onSubmit={(e) => {
            e.preventDefault();
            setQuery(q);
          }}
        >
          <input className={inputCls} placeholder="name or public id" value={q} onChange={(e) => setQ(e.target.value)} />
        </form>
      }
    >
      <Table rows={data?.items ?? []} cols={['public_id', 'name', 'level', 'status', 'balance', 'supporter', 'last_active_at']} actions={(r) => <Btn onClick={() => setSel(String(r.public_id))}>Open</Btn>} />
    </Box>
  );
}

/** Chat message reports carry a snapshot (the message and a few before it): kept even after the 30-day deletion. */
interface ChatSnapshot {
  text: string;
  at: number;
  sender: { publicId: string; name: string } | null;
  reporter: { publicId: string; name: string } | null;
  context: { from: string | null; text: string; at: number }[];
}
const snapshotOf = (r: Row): ChatSnapshot | null => {
  if (typeof r.snapshot !== 'string') return null;
  try {
    return JSON.parse(r.snapshot) as ChatSnapshot;
  } catch {
    return null;
  }
};
const withSnapshot = (r: Row): Row => {
  const { snapshot: _omit, ...rest } = r;
  const s = snapshotOf(r);
  return { ...rest, message: s ? `${s.sender?.name ?? '?'}: ${s.text}` : null };
};

function ChatSnapshots({ rows }: { rows: Row[] }) {
  const chats = rows.map((r) => [r, snapshotOf(r)] as const).filter((x): x is readonly [Row, ChatSnapshot] => x[1] !== null);
  if (!chats.length) return null;
  return (
    <div className="mt-3 space-y-2">
      {chats.map(([r, s]) => (
        <div key={String(r.id)} className="rounded-lg bg-white/[0.04] p-2 text-sm">
          <div className="mb-1 text-xs text-slate-400">
            Report #{String(r.id)} · {s.sender?.name} ({s.sender?.publicId}) → {s.reporter?.name} ({s.reporter?.publicId})
          </div>
          {s.context.map((m, i) => (
            <div key={i} className="text-slate-400">
              <span className="font-mono text-xs">{m.from === s.sender?.publicId ? s.sender?.name : s.reporter?.name}:</span> {m.text}
            </div>
          ))}
          <div className="font-semibold text-rose-300">
            <span className="font-mono text-xs">{s.sender?.name}:</span> {s.text}
          </div>
        </div>
      ))}
    </div>
  );
}

function Moderation() {
  const reports = useGet<{ items: Row[] }>('/admin/reports');
  const appeals = useGet<{ items: Row[] }>('/admin/appeals');
  const m = useMutate(() => (reports.reload(), appeals.reload()));
  return (
    <>
      <Box title="Open reports">
        <Table
          rows={(reports.data?.items ?? []).map(withSnapshot)}
          cols={['id', 'reporter', 'target_type', 'target_id', 'reason', 'details', 'message', 'created_at']}
          actions={(r) => (
            <span className="flex gap-1">
              <Btn tone="ok" onClick={() => void m.run('POST', `/admin/reports/${r.id}/resolve`, { status: 'resolved' })}>
                Resolve
              </Btn>
              <Btn onClick={() => void m.run('POST', `/admin/reports/${r.id}/resolve`, { status: 'dismissed' })}>Dismiss</Btn>
              {r.target_type === 'message' && (
                <Btn tone="danger" onClick={() => void m.run('POST', `/admin/chat/messages/${r.target_id}`, { action: 'hide', reason: `report #${String(r.id)}: ${String(r.reason)}` }, 'Hide this chat message for both players?')}>
                  Hide message
                </Btn>
              )}
            </span>
          )}
        />
        <ChatSnapshots rows={reports.data?.items ?? []} />
      </Box>
      <Box title="Open appeals">
        <Table
          rows={appeals.data?.items ?? []}
          cols={['id', 'name', 'public_id', 'action', 'reason', 'text', 'created_at']}
          actions={(r) => (
            <span className="flex gap-1">
              <Btn tone="ok" onClick={() => void m.run('POST', `/admin/appeals/${r.id}/resolve`, { accept: true }, 'Accept appeal and lift the action?')}>
                Accept
              </Btn>
              <Btn tone="danger" onClick={() => void m.run('POST', `/admin/appeals/${r.id}/resolve`, { accept: false })}>
                Reject
              </Btn>
            </span>
          )}
        />
      </Box>
      <p className="text-xs text-slate-400">{m.msg}</p>
    </>
  );
}

function Economy() {
  const { data, err } = useGet<{ flows7d: Row[]; richest: Row[]; prices: Row[] }>('/admin/economy');
  if (err) return <p className="text-rose-400">{err}</p>;
  return (
    <>
      <Box title="Money flows, last 7 days (by ledger type)">
        <Table rows={data?.flows7d ?? []} />
      </Box>
      <Box title="Largest balances">
        <Table rows={data?.richest ?? []} />
      </Box>
      <Box title="Price history">
        <Table rows={data?.prices ?? []} />
      </Box>
    </>
  );
}

function Rankings() {
  const periods = useGet<{ periods: Row[]; rewardBands: Row[] }>('/admin/periods');
  const [status, setStatus] = useState('review');
  const rewards = useGet<{ items: Row[] }>(`/admin/rewards?status=${status}`);
  const m = useMutate(() => (periods.reload(), rewards.reload()));
  return (
    <>
      <Box title="Ranking periods (snapshots are immutable)">
        <Table rows={periods.data?.periods ?? []} actions={(r) => (r.status === 'open' ? <Btn onClick={() => void m.run('POST', `/admin/periods/${r.id}/close`, {}, `Close period ${r.id} now? Snapshots cannot be edited afterwards.`)}>Close</Btn> : null)} />
      </Box>
      <Box title="Reward bands">
        <Table rows={periods.data?.rewardBands ?? []} />
      </Box>
      <Box
        title="Reward claims"
        right={
          <select className={inputCls} value={status} onChange={(e) => setStatus(e.target.value)}>
            {['review', 'pending', 'approved', 'claimed', 'rejected', 'delivered'].map((s) => (
              <option key={s} className="bg-slate-900">
                {s}
              </option>
            ))}
          </select>
        }
      >
        <Table
          rows={rewards.data?.items ?? []}
          cols={['id', 'name', 'public_id', 'source', 'content', 'status', 'created_at']}
          actions={(r) =>
            r.status === 'review' || r.status === 'approved' ? (
              <span className="flex gap-1">
                <Btn tone="ok" onClick={() => void m.run('POST', `/admin/rewards/${r.id}/decision`, { decision: r.status === 'approved' ? 'delivered' : 'approve' })}>
                  {r.status === 'approved' ? 'Delivered' : 'Approve'}
                </Btn>
                <Btn tone="danger" onClick={() => void m.run('POST', `/admin/rewards/${r.id}/decision`, { decision: 'reject', note: window.prompt('Reason') ?? '' })}>
                  Reject
                </Btn>
              </span>
            ) : null
          }
        />
      </Box>
      <p className="text-xs text-slate-400">{m.msg}</p>
    </>
  );
}

/** Owner-only: re-register the webhook, commands and menu button from the Worker's BOT_TOKEN secret. */
function BotSetup({ role }: { role: string }) {
  const [res, setRes] = useState<{ ok: boolean; webhook: string; steps: Record<string, true | string> } | null>(null);
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  const go = async () => {
    if (!window.confirm('Connect the bot: set webhook, commands and menu button?')) return;
    setBusy(true);
    setErr('');
    try {
      setRes(await call('POST', '/admin/telegram/setup', {}));
    } catch (e) {
      setErr((e as Error).message);
    } finally {
      setBusy(false);
    }
  };
  return (
    <Box title="Telegram bot">
      <p className="mb-2 text-xs text-slate-400">Uses the BOT_TOKEN Worker secret. The cron also does this automatically every 10 minutes if the webhook is missing.</p>
      <Btn disabled={role !== 'owner' || busy} onClick={() => void go()}>
        {busy ? 'Connecting…' : 'Connect bot / Подключить бота'}
      </Btn>
      {err && <p className="mt-2 text-xs text-rose-400">{err}</p>}
      {res && (
        <ul className="mt-2 text-xs">
          <li className="text-slate-400">{res.webhook}</li>
          {Object.entries(res.steps).map(([k, v]) => (
            <li key={k} className={v === true ? 'text-emerald-400' : 'text-rose-400'}>
              {v === true ? '✓' : '✗'} {k}
              {v !== true && `: ${v}`}
            </li>
          ))}
        </ul>
      )}
    </Box>
  );
}

function Config({ role }: { role: string }) {
  const { data, reload } = useGet<{ config: Row; defaults: Row; flags: Record<string, boolean> }>('/admin/config');
  const m = useMutate(reload);
  const [edit, setEdit] = useState<Record<string, string>>({});
  if (!data) return <p>Loading…</p>;
  return (
    <>
      <BotSetup role={role} />
      <Box title="Feature flags">
        <p className="mb-2 text-xs text-amber-300">monetization and real_prizes can only be changed by the owner and are OFF by default.</p>
        <div className="grid gap-2 md:grid-cols-3">
          {Object.entries(data.flags).map(([k, on]) => {
            const ownerOnly = k === 'monetization' || k === 'real_prizes';
            return (
              <div key={k} className="flex items-center justify-between rounded-md bg-white/5 px-3 py-2">
                <span className="text-sm">
                  {k} {ownerOnly && '🔒'}
                </span>
                <Btn tone={on ? 'ok' : 'base'} disabled={ownerOnly && role !== 'owner'} onClick={() => void m.run('PUT', `/admin/flags/${k}`, { enabled: !on }, `${on ? 'Disable' : 'Enable'} ${k}?`)}>
                  {on ? 'ON' : 'OFF'}
                </Btn>
              </div>
            );
          })}
        </div>
      </Box>
      <Box title="Game config">
        <table>
          <tbody>
            {Object.entries(data.config).map(([k, v]) => (
              <tr key={k}>
                <td className="w-64">{k}</td>
                <td>
                  <input className={`${inputCls} w-full font-mono`} value={edit[k] ?? JSON.stringify(v)} onChange={(e) => setEdit({ ...edit, [k]: e.target.value })} />
                </td>
                <td className="text-xs text-slate-500">default {JSON.stringify(data.defaults[k])}</td>
                <td>
                  {edit[k] !== undefined && edit[k] !== JSON.stringify(v) && (
                    <Btn
                      onClick={() => {
                        let value: unknown;
                        try {
                          value = JSON.parse(edit[k]!);
                        } catch {
                          return window.alert('Invalid JSON');
                        }
                        void m.run('PUT', `/admin/config/${k}`, { value }, `Set ${k}?`);
                      }}
                    >
                      Save
                    </Btn>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </Box>
      <p className="text-xs text-slate-400">{m.msg}</p>
    </>
  );
}

function Content() {
  const [title, setTitle] = useState('');
  const [kind, setKind] = useState('sort');
  const [days, setDays] = useState('7');
  const products = useGet<{ items: Row[] }>('/admin/products');
  const m = useMutate(products.reload);
  return (
    <>
      <Box title="New championship (equal start: same puzzle seed for everyone)">
        <div className="flex flex-wrap gap-2">
          <input className={inputCls} placeholder="title" value={title} onChange={(e) => setTitle(e.target.value)} />
          <select className={inputCls} value={kind} onChange={(e) => setKind(e.target.value)}>
            {['sort', 'route', 'cashier', 'sequence'].map((k) => (
              <option key={k} className="bg-slate-900">
                {k}
              </option>
            ))}
          </select>
          <input className={`${inputCls} w-20`} value={days} onChange={(e) => setDays(e.target.value.replace(/\D/g, ''))} />
          <span className="self-center text-sm text-slate-400">days</span>
          <Btn
            disabled={title.trim().length < 3 || !Number(days)}
            onClick={() => {
              const now = Date.now();
              void m.run('POST', '/admin/championships', { title, kind, startsAt: now, endsAt: now + Number(days) * 86400_000, rules: { attemptsPerDay: 3, difficulty: 3, rewards: [] } }, 'Create championship?');
            }}
          >
            Create
          </Btn>
        </div>
      </Box>
      <Box title="Stars products (store is disabled unless the monetization flag is ON)">
        <Table
          rows={products.data?.items ?? []}
          actions={(r) => (
            <Btn onClick={() => void m.run('PUT', `/admin/products/${r.id}`, { priceStars: Number(r.price_stars), active: !r.active }, `${r.active ? 'Deactivate' : 'Activate'} ${r.id}?`)}>{r.active ? 'Deactivate' : 'Activate'}</Btn>
          )}
        />
      </Box>
      <p className="text-xs text-slate-400">{m.msg}</p>
    </>
  );
}

function Payments() {
  const { data, reload } = useGet<{ items: Row[]; anomalies: Row[] }>('/admin/payments');
  const m = useMutate(reload);
  return (
    <>
      <Box title="Telegram Stars payments">
        <Table
          rows={data?.items ?? []}
          actions={(r) =>
            r.status === 'fulfilled' ? (
              <Btn
                tone="danger"
                onClick={() => {
                  const reason = window.prompt('Refund reason (min 3 chars)');
                  if (reason) void m.run('POST', `/admin/payments/${r.id}/refund`, { reason }, 'Refund these Stars via Telegram and revoke the goods?');
                }}
              >
                Refund
              </Btn>
            ) : null
          }
        />
      </Box>
      <Box title="Payment events needing attention">
        <Table rows={data?.anomalies ?? []} />
      </Box>
      <p className="text-xs text-slate-400">{m.msg}</p>
    </>
  );
}

function Audit() {
  const [cursor, setCursor] = useState(0);
  const { data } = useGet<{ items: Row[]; nextCursor: number | null }>(`/admin/audit${cursor ? `?cursor=${cursor}` : ''}`);
  return (
    <Box title="Audit log (append-only)" right={data?.nextCursor ? <Btn onClick={() => setCursor(data.nextCursor!)}>Older →</Btn> : null}>
      <Table rows={data?.items ?? []} cols={['id', 'created_at', 'actor', 'action', 'target_type', 'target_id', 'details']} />
    </Box>
  );
}

// ---------------- Shell ----------------

interface AdminMe {
  role: string;
  areas: string[] | '*';
  publicId: string | null;
}

const SECTIONS: { id: string; label: string; area: string; render: (me: AdminMe) => ReactNode }[] = [
  { id: 'overview', label: 'Overview', area: 'players', render: () => <Overview /> },
  { id: 'players', label: 'Players', area: 'players', render: (me) => <Players role={me.role} /> },
  { id: 'moderation', label: 'Reports & appeals', area: 'moderation', render: () => <Moderation /> },
  { id: 'economy', label: 'Economy', area: 'economy', render: () => <Economy /> },
  { id: 'rankings', label: 'Rankings & rewards', area: 'rankings', render: () => <Rankings /> },
  { id: 'content', label: 'Championships & store', area: 'content', render: () => <Content /> },
  { id: 'config', label: 'Config & flags', area: 'config', render: (me) => <Config role={me.role} /> },
  { id: 'payments', label: 'Payments', area: 'payments', render: () => <Payments /> },
  { id: 'audit', label: 'Audit log', area: 'audit', render: () => <Audit /> },
  { id: 'grants', label: 'Grants (owner)', area: 'roles', render: (me) => <Grants publicId={me.publicId} /> },
];

function Login({ onDone }: { onDone: () => void }) {
  const [code, setCode] = useState('');
  const [err, setErr] = useState('');
  const submit = async (path: string, body: unknown) => {
    try {
      const r = await call<{ token: string }>('POST', path, body);
      sessionStorage.setItem(TOKEN_KEY, r.token);
      onDone();
    } catch (e) {
      setErr((e as Error).message);
    }
  };
  return (
    <div className="mx-auto mt-24 max-w-sm rounded-xl border border-white/10 bg-white/[0.03] p-6">
      <h1 className="mb-1 text-xl font-black tracking-widest">PARALLEL · ADMIN</h1>
      <p className="mb-4 text-sm text-slate-400">Send /admin to the bot from a staff account and paste the one-time code (valid 10 minutes).</p>
      <input className={`${inputCls} mb-3 w-full`} placeholder="one-time code" value={code} onChange={(e) => setCode(e.target.value.trim())} />
      <Btn disabled={code.length < 16} onClick={() => void submit('/auth/admin', { code })}>
        Sign in
      </Btn>
      {import.meta.env.DEV && (
        <button className="ml-3 text-sm text-slate-400 underline" onClick={() => void submit('/auth/admin/dev', { telegramId: Number(window.prompt('Dev Telegram id (must be in ADMIN_TELEGRAM_IDS)') ?? 0) })}>
          dev login
        </button>
      )}
      {err && <p className="mt-3 text-sm text-rose-400">{err}</p>}
    </div>
  );
}

function App() {
  const [me, setMe] = useState<AdminMe | null>(null);
  const [phase, setPhase] = useState<'boot' | 'login' | 'in'>('boot');
  const [sec, setSec] = useState('overview');
  const load = useCallback(() => {
    call<AdminMe>('GET', '/admin/me')
      .then((m) => (setMe(m), setPhase('in')))
      .catch(() => setPhase('login'));
  }, []);
  useEffect(load, [load]);
  if (phase === 'boot') return <p className="p-6">Loading…</p>;
  if (phase === 'login' || !me) return <Login onDone={load} />;
  const allowed = SECTIONS.filter((s) => me.areas === '*' || me.areas.includes(s.area));
  const cur = allowed.find((s) => s.id === sec) ?? allowed[0];
  return (
    <div className="flex min-h-screen">
      <aside className="w-56 shrink-0 border-r border-white/10 p-4">
        <div className="mb-1 font-black tracking-widest">PARALLEL</div>
        <div className="mb-4 text-xs text-slate-400">role: {me.role}</div>
        {allowed.map((s) => (
          <button key={s.id} onClick={() => setSec(s.id)} className={`mb-1 block w-full rounded-md px-3 py-1.5 text-left text-sm ${cur?.id === s.id ? 'bg-violet-600' : 'hover:bg-white/5'}`}>
            {s.label}
          </button>
        ))}
        <button
          className="mt-6 text-xs text-slate-500 underline"
          onClick={() => {
            sessionStorage.removeItem(TOKEN_KEY);
            setPhase('login');
          }}
        >
          sign out
        </button>
      </aside>
      <main className="min-w-0 flex-1 p-6">{cur?.render(me)}</main>
    </div>
  );
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
