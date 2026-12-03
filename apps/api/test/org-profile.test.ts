import { describe, expect, it } from 'vitest';
import { normalizePublicText, publicTextIssue } from '@parallel/shared';
import { makeWorld } from './helpers';

type W = ReturnType<typeof makeWorld>;
const setLevel = (w: W, userId: number) => w.db.raw.prepare('UPDATE player_profiles SET xp = 1000, level = 10 WHERE user_id = ?').run(userId);

describe('public text filter', () => {
  it('rejects links, contacts, abuse and shouting; keeps normal pitches', () => {
    expect(publicTextIssue('Строим город вместе, платим каждый день!')).toBeNull();
    expect(publicTextIssue('We hire builders and drivers. Fair pay, friendly team.')).toBeNull();
    expect(publicTextIssue('join t.me/somechannel')).toBe('link');
    expect(publicTextIssue('see example . com for more')).toBe('link');
    expect(publicTextIssue('пишите @my_manager')).toBe('contact');
    expect(publicTextIssue('звоните +7 999 123 45 67')).toBe('contact');
    expect(publicTextIssue('вы все с у к а')).toBe('profanity');
    expect(publicTextIssue('ЛУЧШАЯ КОМПАНИЯ ГОРОДА ВСТУПАЙ СРОЧНО')).toBe('spam');
    expect(normalizePublicText('  a  \n\n\n\n b ​ ')).toBe('a\n\nb');
  });
});

describe('organization public profile', () => {
  it('lets the owner publish a pitch that job seekers can find, and moderators hide it', async () => {
    const w = makeWorld();
    const a = await w.player(1001, 'Alice');
    const b = await w.player(1002, 'Bobby');
    setLevel(w, a.userId);
    const o = await w.req('POST', '/orgs', { name: 'Nova Build', type: 'construction', tagline: 'We build the city', logo: { shape: 0, color: 1, symbol: 2 } }, a.token);
    expect(o.status, JSON.stringify(o.body)).toBe(201);
    const id = o.body.org.id;
    expect(o.body.org.tagline).toBe('We build the city');
    expect(o.body.org.recruiting).toBe(true);

    // owner edits the profile
    const about = 'Строим дома и офисы.\n\n\n\nПлатим за каждую смену, растим до прораба.';
    const up = await w.req('PUT', `/orgs/${id}`, { tagline: 'Строим Nova City', description: about, hiring: ['builder', 'architect', 'builder'] }, a.token);
    expect(up.status, JSON.stringify(up.body)).toBe(200);
    expect(up.body.org.description).toBe('Строим дома и офисы.\n\nПлатим за каждую смену, растим до прораба.');
    expect(up.body.org.hiring).toEqual(['builder', 'architect']);

    // filters for job seekers
    const forBuilders = await w.req('GET', '/orgs?hiring=builder', undefined, b.token);
    expect(forBuilders.body.items.map((x: { id: number }) => x.id)).toEqual([id]);
    expect((await w.req('GET', '/orgs?hiring=courier', undefined, b.token)).body.items).toEqual([]);
    expect((await w.req('GET', '/orgs?q=nova%20city', undefined, b.token)).body.items).toHaveLength(1);

    // the building card shows the pitch of an org-owned building
    w.db.raw.prepare("UPDATE buildings SET owner_type = 'org', owner_id = ? WHERE id = (SELECT MIN(id) FROM buildings)").run(id);
    const bid = w.one<{ id: number }>('SELECT MIN(id) AS id FROM buildings').id;
    const card = await w.req('GET', `/world/buildings/${bid}`, undefined, b.token);
    expect(card.body.org).toMatchObject({ id, tagline: 'Строим Nova City', recruiting: true });

    // only manage_org may edit; bad text and unknown professions are refused
    expect((await w.req('PUT', `/orgs/${id}`, { tagline: 'hacked' }, b.token)).body.error.code).toBe('no_permission');
    const link = await w.req('PUT', `/orgs/${id}`, { description: 'Join us at www.example.com' }, a.token);
    expect(link.body.error).toMatchObject({ code: 'text_rejected', details: { field: 'description', reason: 'link' } });
    expect((await w.req('PUT', `/orgs/${id}`, { tagline: 'x'.repeat(81) }, a.token)).body.error.code).toBe('bad_request');
    expect((await w.req('PUT', `/orgs/${id}`, { hiring: ['wizard'] }, a.token)).body.error.code).toBe('bad_request');

    // closing recruitment removes it from the hiring filter
    await w.req('PUT', `/orgs/${id}`, { recruiting: false }, a.token);
    expect((await w.req('GET', '/orgs?hiring=builder', undefined, b.token)).body.items).toEqual([]);

    // moderation: hidden for everyone, audited, the owner is told; editing publishes again
    const adm = await w.req('POST', '/auth/admin/dev', { telegramId: 999 });
    expect(adm.status, JSON.stringify(adm.body)).toBe(200);
    expect((await w.req('POST', `/admin/orgs/${id}/about`, { action: 'hide', reason: 'misleading pay promises' }, adm.body.token)).status).toBe(200);
    const hidden = await w.req('GET', `/orgs/${id}`, undefined, b.token);
    expect(hidden.body.org).toMatchObject({ tagline: '', description: '', aboutHidden: true });
    expect(w.all("SELECT * FROM audit_logs WHERE action = 'moderation.org_about_hide'")).toHaveLength(1);
    expect(w.all("SELECT * FROM notifications WHERE user_id = ? AND kind = 'moderation'", a.userId)).toHaveLength(1);
    w.advance(60_000); // edit rate limit: 6 per minute per editor
    expect((await w.req('PUT', `/orgs/${id}`, { tagline: 'Честная стройка' }, a.token)).status).toBe(200);
    expect((await w.req('GET', `/orgs/${id}`, undefined, b.token)).body.org).toMatchObject({ tagline: 'Честная стройка', aboutHidden: false });

    // org names go through the abuse filter too
    setLevel(w, b.userId);
    expect((await w.req('POST', '/orgs', { name: 'Fuck Corp', type: 'company', logo: { shape: 0, color: 1, symbol: 2 } }, b.token)).body.error.code).toBe('invalid_name');
  });
});
