// RFI çekirdeği (dilim 3.1a, ADR 0030): iki iş akışı, ball in court, görünürlük, resmi yanıt.
import { randomUUID } from 'node:crypto';
import type { Project, Rfi, RfiConfig, RfiDetail } from '@cde/shared';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { buildApp } from './app.js';
import { loadConfig } from './config.js';
import { createInfraDeps } from './infra/deps.js';
import { AUDIENCE, createTestKeys, ISSUER } from './test/helpers.js';

const infra = createInfraDeps(loadConfig());
const db = infra.prisma;
const run = randomUUID().slice(0, 8);
let keys: Awaited<ReturnType<typeof createTestKeys>>;
let app: ReturnType<typeof buildApp>;

type Who = 'admin' | 'ali' | 'mert' | 'r1' | 'r2' | 'opt' | 'koord' | 'göz' | 'yok';
const userId: Partial<Record<Who, string>> = {};
const id = (who: Who) => userId[who] ?? '';
const email = (who: Who) => `${who}-${run}@rfi.test`.replace('ö', 'o');
type Method = 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';

async function call(who: Who, method: Method, url: string, payload?: object) {
  const token = await keys.sign({
    sub: `rfi-${run}-${who}`,
    preferred_username: `${who}-${run}`.replace('ö', 'o'),
    name: `${who} ${run}`,
    email: email(who),
    email_verified: true,
    realm_access: { roles: who === 'admin' ? ['project-creator'] : [] },
  });
  const res = await app.inject({
    method,
    url,
    headers: { authorization: `Bearer ${token}` },
    ...(payload ? { payload: payload as Record<string, unknown> } : {}),
  });
  return { status: res.statusCode, body: res.body ? res.json() : undefined };
}

let project: Project;
const base = () => `/projects/${project.id}`;
const act = (who: Who, rfiId: string, action: string, extra: object = {}) =>
  call(who, 'POST', `/rfis/${rfiId}/transitions`, { action, ...extra });
const bic = (r: Rfi) => r.ballInCourt.map((p) => p.principalId).sort();

beforeAll(async () => {
  keys = await createTestKeys();
  app = buildApp({
    ...infra.deps,
    auth: { issuer: ISSUER, audience: AUDIENCE, getKey: keys.getKey },
  });
  for (const who of ['admin', 'ali', 'mert', 'r1', 'r2', 'opt', 'koord', 'göz', 'yok'] as const)
    userId[who] = (await call(who, 'GET', '/me')).body.id;
  project = (await call('admin', 'POST', '/projects', { name: 'RFI', code: `RF-${run}` })).body;
  for (const who of ['ali', 'mert', 'r1', 'r2', 'opt', 'koord', 'göz', 'yok'] as const)
    await call('admin', 'POST', `${base()}/members`, { email: email(who) });
  const perm = (who: Who, level: string) =>
    call('admin', 'PUT', `${base()}/tools/rfis/permissions`, {
      principalType: 'member',
      principalId: id(who),
      level,
    });
  await perm('ali', 'creator');
  await perm('mert', 'manager');
  await perm('r1', 'reviewer');
  await perm('r2', 'reviewer');
  await perm('opt', 'reviewer');
  await perm('koord', 'coordinator');
  await perm('göz', 'creator'); // ilgisiz oluşturan: açık RFI'yı görmez, kapalıyı görür
});

afterAll(async () => {
  const ids = Object.values(userId);
  await db.project.deleteMany({ where: { createdById: { in: ids } } });
  await db.auditLog.deleteMany({ where: { actorId: { in: ids } } });
  await db.user.deleteMany({ where: { id: { in: ids } } });
  await app.close();
  await infra.close();
});

describe('RFI yapılandırması', () => {
  it('varsayılan "Genel" tipi kurulur; erişimi olmayana 403; tip ve ayarı yalnızca proje yöneticisi', async () => {
    const cfg = (await call('ali', 'GET', `${base()}/rfi-config`)).body as RfiConfig;
    expect(cfg.level).toBe('creator');
    expect(cfg.types.map((t) => [t.name, t.workflow, t.isDefault])).toEqual([
      ['Genel', 'default', true],
    ]);
    expect((await call('yok', 'GET', `${base()}/rfi-config`)).status).toBe(403);
    expect(
      (await call('yok', 'POST', `${base()}/rfis`, { title: 'X', question: 'S?' })).status,
    ).toBe(403);
    const coordType = {
      name: 'Koordinatörlü',
      workflow: 'coordinator',
      defaults: { coordinatorId: id('koord') },
    };
    expect((await call('mert', 'POST', `${base()}/rfi-types`, coordType)).status).toBe(403);
    expect((await call('admin', 'POST', `${base()}/rfi-types`, coordType)).status).toBe(201);
    // Yetkisi yetmeyen kişi varsayılan koordinatör olamaz
    expect(
      (
        await call('admin', 'POST', `${base()}/rfi-types`, {
          name: 'Bozuk',
          workflow: 'coordinator',
          defaults: { coordinatorId: id('ali') },
        })
      ).body.error,
    ).toBe('invalid_participant');
  });
});

describe('RFI varsayılan iş akışı', () => {
  let rfi: Rfi;

  it('taslak: yalnızca oluşturan ve yönetici görür; gönderince top yöneticide', async () => {
    const res = await call('ali', 'POST', `${base()}/rfis`, {
      title: 'Kolon donatısı',
      question: 'C3 kolonunda etriye aralığı nedir?',
      managerId: id('mert'),
      reviewers: [id('r1'), id('r2')],
      optionalReviewers: [id('opt')],
    });
    expect(res.status).toBe(201);
    rfi = res.body;
    expect(rfi).toMatchObject({ status: 'draft', number: 1 });
    expect(bic(rfi)).toEqual([id('ali')]);
    expect((await call('r1', 'GET', `/rfis/${rfi.id}`)).status).toBe(404);
    expect((await call('mert', 'GET', `/rfis/${rfi.id}`)).status).toBe(200);
    // Oluşturan açamaz (yalnızca gönderir)
    expect((await act('ali', rfi.id, 'open')).status).toBe(403);
    rfi = (await act('ali', rfi.id, 'submit')).body;
    expect(rfi).toMatchObject({ status: 'submitted', holder: 'manager' });
    expect(bic(rfi)).toEqual([id('mert')]);
    const n = await db.notification.findFirst({ where: { userId: id('mert'), recordId: rfi.id } });
    expect(n?.kind).toBe('record.published');
  });

  it('açık RFI: inceleyen seviyesi görür, ilgisiz oluşturan görmez', async () => {
    expect((await call('r1', 'GET', `/rfis/${rfi.id}`)).status).toBe(200);
    expect((await call('göz', 'GET', `/rfis/${rfi.id}`)).status).toBe(404);
    const list = (await call('göz', 'GET', `${base()}/rfis`)).body;
    expect(list.items).toHaveLength(0);
  });

  it('inceleme: her zorunlu inceleyen yanıtlayınca kendiliğinden cevaplandı; isteğe bağlı engellemez', async () => {
    rfi = (await act('mert', rfi.id, 'open')).body;
    expect(rfi).toMatchObject({ status: 'in_review', holder: 'reviewers' });
    expect(bic(rfi)).toEqual([id('r1'), id('r2')].sort());
    expect(rfi.submittedAt).not.toBeNull();
    // İsteğe bağlı inceleyen istediği an yanıtlar; topu etkilemez
    rfi = (await call('opt', 'PUT', `/rfis/${rfi.id}/response`, { body: 'Bence 10 cm' })).body;
    expect(rfi.status).toBe('in_review');
    rfi = (await call('r1', 'PUT', `/rfis/${rfi.id}/response`, { body: 'Ø8/10' })).body;
    expect(bic(rfi)).toEqual([id('r2')]);
    // r1 yanıtını düzenleyebilir (top hâlâ inceleyenlerde)
    expect(
      (await call('r1', 'PUT', `/rfis/${rfi.id}/response`, { body: 'Ø8/10 sıklaştırma' })).status,
    ).toBe(200);
    rfi = (await call('r2', 'PUT', `/rfis/${rfi.id}/response`, { body: 'Ø8/15' })).body;
    expect(rfi).toMatchObject({ status: 'answered', holder: 'manager' });
    expect(bic(rfi)).toEqual([id('mert')]);
    // Artık zorunlu inceleyen yanıtlayamaz
    expect((await call('r1', 'PUT', `/rfis/${rfi.id}/response`, { body: 'x' })).status).toBe(403);
  });

  it('kapatma: yanıtlardan seçilir; ayar kapalıyken metin düzenlenemez; kapalı ilgisize görünür', async () => {
    const detail = (await call('mert', 'GET', `/rfis/${rfi.id}`)).body as RfiDetail;
    expect(detail.responses.map((x) => x.body)).toEqual([
      'Bence 10 cm',
      'Ø8/10 sıklaştırma',
      'Ø8/15',
    ]);
    const r1 = detail.responses.find((x) => x.author.id === id('r1'));
    expect((await act('mert', rfi.id, 'close', { officialResponse: 'Kendi yanıtım' })).status).toBe(
      403,
    );
    expect((await act('mert', rfi.id, 'close')).body.error).toBe('response_required');
    rfi = (await act('mert', rfi.id, 'close', { responseIds: [r1?.id] })).body;
    expect(rfi).toMatchObject({ status: 'closed', officialResponse: 'Ø8/10 sıklaştırma' });
    expect(bic(rfi)).toEqual([id('ali')]);
    expect((await call('göz', 'GET', `/rfis/${rfi.id}`)).status).toBe(200);
    expect(rfi.can.transitions).toEqual([]);
  });

  it('yeniden açma ayarla: kapanış öncesi duruma döner', async () => {
    expect(
      (await call('admin', 'PUT', `${base()}/rfi-settings`, { reopenClosed: true })).status,
    ).toBe(200);
    rfi = (await call('mert', 'GET', `/rfis/${rfi.id}`)).body.rfi;
    expect(rfi.can.transitions.map((t) => t.action)).toEqual(['reopen']);
    rfi = (await act('mert', rfi.id, 'reopen')).body;
    expect(rfi).toMatchObject({ status: 'answered', holder: 'manager', closedAt: null });
    await call('admin', 'PUT', `${base()}/rfi-settings`, { reopenClosed: false });
  });

  it('erken kapatma resmi yanıt ister; atlanan inceleyen topu bırakır; inceleyen geri gönderir', async () => {
    const mk = async () =>
      (
        await call('ali', 'POST', `${base()}/rfis`, {
          title: 'İkinci',
          question: 'S?',
          managerId: id('mert'),
          reviewers: [id('r1'), id('r2')],
          draft: false,
        })
      ).body as Rfi;
    const a = await mk();
    expect(a.status).toBe('submitted');
    expect((await act('mert', a.id, 'close')).body.error).toBe('response_required');
    expect(
      (await act('mert', a.id, 'close', { officialResponse: 'Projede var' })).body,
    ).toMatchObject({
      status: 'closed',
      officialResponse: 'Projede var',
    });

    let b = await mk();
    b = (await act('mert', b.id, 'open')).body;
    b = (await call('r1', 'PUT', `/rfis/${b.id}/response`, { body: 'Tamam' })).body;
    expect((await call('r1', 'POST', `/rfis/${b.id}/reviewers/${id('r2')}/skip`)).status).toBe(403);
    b = (await call('mert', 'POST', `/rfis/${b.id}/reviewers/${id('r2')}/skip`)).body;
    expect(b).toMatchObject({ status: 'answered', holder: 'manager' });
    expect(b.reviewers.find((r) => r.principalId === id('r2'))?.skipped).toBe(true);

    let c = await mk();
    c = (await act('mert', c.id, 'open')).body;
    c = (await act('r2', c.id, 'return')).body;
    expect(c).toMatchObject({ status: 'submitted', holder: 'manager' });
  });

  it('aynı anda iki geçiş: biri işler, diğeri reddedilir', async () => {
    const d = (
      await call('ali', 'POST', `${base()}/rfis`, {
        title: 'Yarış',
        question: 'S?',
        managerId: id('mert'),
        reviewers: [id('r1')],
        draft: false,
      })
    ).body as Rfi;
    const [x, y] = await Promise.all([act('mert', d.id, 'open'), act('mert', d.id, 'open')]);
    expect([x.status, y.status].sort()).toEqual([200, 409]);
  });
});

describe('RFI düzenleme, konum, yorum, geçersiz sayma', () => {
  it('taslakta oluşturan düzenler; gönderilince yalnızca yönetici; tip yalnızca taslakta değişir', async () => {
    const loc = await call('admin', 'POST', `${base()}/locations`, {
      parentId: null,
      name: 'Blok A',
    });
    expect(loc.status).toBe(201);
    let r = (
      await call('ali', 'POST', `${base()}/rfis`, {
        title: 'Taslak',
        question: 'S?',
        managerId: id('mert'),
        locationId: loc.body.id,
      })
    ).body as Rfi;
    expect(r.location?.path).toEqual(['Blok A']);
    // Konum RFI'da kullanılıyor: silinmez
    expect((await call('admin', 'DELETE', `/locations/${loc.body.id}`)).status).toBe(409);
    // Başka projenin/olmayan konum reddedilir
    expect((await call('ali', 'PATCH', `/rfis/${r.id}`, { locationId: randomUUID() })).status).toBe(
      400,
    );
    // Yetkisi yetmeyen yönetici atanamaz
    expect((await call('ali', 'PATCH', `/rfis/${r.id}`, { managerId: id('r1') })).body.error).toBe(
      'invalid_participant',
    );
    r = (await call('ali', 'PATCH', `/rfis/${r.id}`, { title: 'Taslak 2', priority: 'high' })).body;
    expect(r).toMatchObject({ title: 'Taslak 2', priority: 'high' });
    r = (await act('ali', r.id, 'submit')).body;
    expect((await call('ali', 'PATCH', `/rfis/${r.id}`, { title: 'X' })).status).toBe(403);
    const cfg = (await call('admin', 'GET', `${base()}/rfi-config`)).body as RfiConfig;
    const other = cfg.types.find((t) => !t.isDefault);
    expect((await call('mert', 'PATCH', `/rfis/${r.id}`, { typeId: other?.id })).status).toBe(409);
    expect((await call('mert', 'PATCH', `/rfis/${r.id}`, { title: 'Yönetici' })).body.title).toBe(
      'Yönetici',
    );

    // Yorum: görebilen yazar, görmeyen 404; etkinlikte yorum ve durum değişikliği
    expect(
      (await call('mert', 'POST', `/rfis/${r.id}/comments`, { body: 'Bakıyorum' })).status,
    ).toBe(201);
    expect((await call('göz', 'POST', `/rfis/${r.id}/comments`, { body: 'x' })).status).toBe(404);
    const d = (await call('ali', 'GET', `/rfis/${r.id}`)).body as RfiDetail;
    expect(d.activity.map((a) => a.kind)).toEqual(
      expect.arrayContaining(['comment', 'rfi_status']),
    );

    // Geçersiz sayma yalnızca yönetici; sonra eylem ve yorum yok
    expect((await act('ali', r.id, 'void')).status).toBe(403);
    r = (await act('mert', r.id, 'void')).body;
    expect(r.status).toBe('void');
    expect(bic(r)).toEqual([]);
    expect((await call('mert', 'POST', `/rfis/${r.id}/comments`, { body: 'x' })).status).toBe(409);
  });
});

describe('RFI koordinatörlü iş akışı', () => {
  it('yönetici koordinatöre açar, koordinatör doğrudan yanıtlar; yönetici resmi yanıtla kapatır', async () => {
    const cfg = (await call('admin', 'GET', `${base()}/rfi-config`)).body as RfiConfig;
    const type = cfg.types.find((t) => t.workflow === 'coordinator');
    let r = (
      await call('ali', 'POST', `${base()}/rfis`, {
        title: 'Cephe',
        question: 'Panel derzi?',
        typeId: type?.id,
        managerId: id('mert'),
        reviewers: [id('r1')],
        draft: false,
      })
    ).body as Rfi;
    expect(r.coordinator?.principalId).toBe(id('koord')); // tipin varsayılanı
    r = (await act('mert', r.id, 'open')).body;
    expect(r).toMatchObject({ status: 'in_review', holder: 'coordinator' });
    expect(bic(r)).toEqual([id('koord')]);
    // Yöneticinin bu durumda geçersiz saymaktan başka eylemi yok
    expect(r.can.transitions.map((t) => t.action)).toEqual(['void']);
    r = (await act('koord', r.id, 'forward')).body;
    expect(r).toMatchObject({ status: 'in_review', holder: 'reviewers' });
    r = (await call('r1', 'PUT', `/rfis/${r.id}/response`, { body: '8 mm' })).body;
    expect(r).toMatchObject({ status: 'answered', holder: 'coordinator' });
    expect((await act('koord', r.id, 'answer')).body.error).toBe('response_required');
    r = (await act('koord', r.id, 'answer', { officialResponse: '8 mm, silikon' })).body;
    expect(r).toMatchObject({
      status: 'answered',
      holder: 'manager',
      officialResponse: '8 mm, silikon',
    });
    r = (await act('mert', r.id, 'return', { target: 'coordinator_answer' })).body;
    expect(r).toMatchObject({ status: 'answered', holder: 'coordinator' });
    r = (await act('koord', r.id, 'answer', { officialResponse: '8 mm, poliüretan' })).body;
    r = (await act('mert', r.id, 'close')).body;
    expect(r).toMatchObject({ status: 'closed', officialResponse: '8 mm, poliüretan' });
  });
});

describe('RFI işlem kaydı', () => {
  it('eylemler RFI kategorisinde', async () => {
    const log = await call('admin', 'GET', `${base()}/activity?categories=rfis`);
    const labels = (log.body.items as { label: string }[]).map((i) => i.label);
    expect(labels).toContain('RFI oluşturuldu');
    expect(labels).toContain('RFI durumu değişti');
    expect(labels).toContain('RFI yanıtlandı');
  });
});
