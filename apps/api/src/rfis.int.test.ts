// RFI çekirdeği (dilim 3.1a, ADR 0030): iki iş akışı, ball in court, görünürlük, resmi yanıt.
import { randomUUID } from 'node:crypto';
import type { Project, Rfi, RfiConfig, RfiDetail } from '@cde/shared';
import ExcelJS from 'exceljs';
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

  it('tipi yalnızca adıyla düzenlemek diğer alanları değiştirmez (varsayılan tip dahil)', async () => {
    const cfg = (await call('admin', 'GET', `${base()}/rfi-config`)).body as RfiConfig;
    const genel = cfg.types.find((t) => t.isDefault);
    const res = await call('admin', 'PATCH', `/rfi-types/${genel?.id}`, { name: 'Genel RFI' });
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ name: 'Genel RFI', isDefault: true, active: true });
    const koord = cfg.types.find((t) => t.workflow === 'coordinator');
    const k = await call('admin', 'PATCH', `/rfi-types/${koord?.id}`, { name: 'Koordinatörlü' });
    expect(k.body.defaults.coordinatorId).toBe(id('koord'));
    await call('admin', 'PATCH', `/rfi-types/${genel?.id}`, { name: 'Genel' });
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

async function uploadFile(folderId: string, fileName: string) {
  const data = Buffer.from(`%PDF-1.4 ${run} ${fileName}`);
  const start = await call('admin', 'POST', `/folders/${folderId}/uploads`, {
    fileName,
    sizeBytes: data.length,
  });
  const parts = await call('admin', 'POST', `/uploads/${start.body.uploadId}/parts`, {
    partNumbers: [1],
  });
  const put = await fetch(parts.body.parts[0].url, { method: 'PUT', body: data });
  return (
    await call('admin', 'POST', `/uploads/${start.body.uploadId}/complete`, {
      parts: [{ partNumber: 1, etag: put.headers.get('etag') ?? '' }],
    })
  ).body as { id: string; name: string };
}

async function attach(who: Who, rfiId: string, fileName: string) {
  const data = Buffer.from(`ek ${run}`);
  const start = await call(who, 'POST', `/rfis/${rfiId}/attachments/uploads`, {
    fileName,
    sizeBytes: data.length,
  });
  if (start.status !== 201) return start;
  const parts = await call(who, 'POST', `/uploads/${start.body.uploadId}/parts`, {
    partNumbers: [1],
  });
  const put = await fetch(parts.body.parts[0].url, { method: 'PUT', body: data });
  return call(who, 'POST', `/uploads/${start.body.uploadId}/complete`, {
    parts: [{ partNumber: 1, etag: put.headers.get('etag') ?? '' }],
  });
}

describe('RFI ekleri ve dosya referansları (3.1c)', () => {
  let rfi: Rfi;
  let open: { id: string; name: string };
  let secret: { id: string; name: string };
  let open2: { id: string; name: string };

  beforeAll(async () => {
    const folder = async (name: string) =>
      (await call('admin', 'POST', '/folders', { parentId: project.rootFolderId, name })).body;
    const acik = await folder('Acik');
    const gizli = await folder('Gizli');
    for (const who of ['ali', 'mert', 'r1'] as const)
      await call('admin', 'PUT', `/folders/${acik.id}/permissions`, {
        principalType: 'member',
        principalId: id(who),
        level: 'view',
      });
    open = await uploadFile(acik.id, 'A-101.pdf');
    secret = await uploadFile(gizli.id, 'GIZLI-teklif.pdf');
    open2 = await uploadFile(acik.id, 'A-102.pdf');
    rfi = (
      await call('ali', 'POST', `${base()}/rfis`, {
        title: 'Ekli',
        question: 'S?',
        managerId: id('mert'),
        reviewers: [id('r1')],
      })
    ).body;
  });

  it('ek: taslakta oluşturan ekler; görmeyen 404; gönderilince oluşturan ekleyemez', async () => {
    expect((await attach('ali', rfi.id, 'foto.jpg')).status).toBe(201);
    expect((await attach('göz', rfi.id, 'x.jpg')).status).toBe(404);
    // Issue yolu RFI kimliğini kabul etmez
    expect(
      (
        await call('ali', 'POST', `/issues/${rfi.id}/attachments/uploads`, {
          fileName: 'x.jpg',
          sizeBytes: 3,
        })
      ).status,
    ).toBe(404);
    const d = (await call('mert', 'GET', `/rfis/${rfi.id}`)).body as RfiDetail;
    expect(d.attachments.map((a) => a.name)).toEqual(['foto.jpg']);
    expect(d.rfi.can.attach).toBe(true);
    rfi = (await act('ali', rfi.id, 'submit')).body;
    expect(rfi.can.attach).toBe(false);
    expect((await attach('ali', rfi.id, 'y.jpg')).status).toBe(403);
    expect((await call('göz', 'GET', `/attachments/${d.attachments[0]?.id}/download`)).status).toBe(
      404,
    );
  });

  it('ek: incelemede inceleyen ekler ve kendi ekini siler; başkasınınkini yalnızca yönetici', async () => {
    rfi = (await act('mert', rfi.id, 'open')).body;
    const res = await attach('r1', rfi.id, 'olcu.pdf');
    expect(res.status).toBe(201);
    const ali = (await call('mert', 'GET', `/rfis/${rfi.id}`)).body.attachments.find(
      (a: { name: string }) => a.name === 'foto.jpg',
    );
    expect((await call('r1', 'DELETE', `/attachments/${ali.id}`)).status).toBe(403);
    expect((await call('r1', 'DELETE', `/attachments/${res.body.id}`)).status).toBe(204);
    expect((await call('mert', 'DELETE', `/attachments/${ali.id}`)).status).toBe(204);
    expect((await call('mert', 'GET', `/rfis/${rfi.id}`)).body.attachments).toEqual([]);
  });

  it('referans: görmediği dosya 404 (varlığı söylenmez); tekrar 409; ad yalnızca görebilene', async () => {
    // Dosyayı görse de ek/referans ekleyemeyen (gönderilmiş RFI'nın oluşturanı) bağlayamaz
    expect(
      (await call('ali', 'POST', `/rfis/${rfi.id}/references`, { documentId: open.id })).status,
    ).toBe(403);
    expect(
      (await call('r1', 'POST', `/rfis/${rfi.id}/references`, { documentId: secret.id })).status,
    ).toBe(404);
    expect(
      (await call('r1', 'POST', `/rfis/${rfi.id}/references`, { documentId: randomUUID() })).status,
    ).toBe(404);
    expect(
      (await call('r1', 'POST', `/rfis/${rfi.id}/references`, { documentId: open.id })).status,
    ).toBe(201);
    expect(
      (await call('mert', 'POST', `/rfis/${rfi.id}/references`, { documentId: open.id })).status,
    ).toBe(409);
    // Proje yöneticisi gizli dosyayı bağlar
    expect(
      (await call('admin', 'POST', `/rfis/${rfi.id}/references`, { documentId: secret.id })).status,
    ).toBe(201);
    const asAdmin = (await call('admin', 'GET', `/rfis/${rfi.id}`)).body as RfiDetail;
    expect(asAdmin.references.map((x) => x.name).sort()).toEqual(['A-101.pdf', 'GIZLI-teklif.pdf']);
    expect(asAdmin.references[0]?.latestVersionNumber).toBe(1);
    const asMert = (await call('mert', 'GET', `/rfis/${rfi.id}`)).body as RfiDetail;
    expect(asMert.references.map((x) => x.name)).toEqual(['A-101.pdf']);
    const body = JSON.stringify(asMert);
    expect(body).not.toContain('GIZLI');
    expect(body).not.toContain(secret.id);
    const refActs = asMert.activity.filter((a) => a.kind === 'reference');
    expect(refActs.map((a) => a.data.name ?? null)).toEqual(['A-101.pdf', null]);
  });

  it('referans kaldırma: bağlayan ya da yönetici; görmediği referans 404', async () => {
    const d = (await call('admin', 'GET', `/rfis/${rfi.id}`)).body as RfiDetail;
    const openRef = d.references.find((x) => x.documentId === open.id);
    const secretRef = d.references.find((x) => x.documentId === secret.id);
    expect((await call('ali', 'DELETE', `/rfis/${rfi.id}/references/${openRef?.id}`)).status).toBe(
      403,
    );
    // Başka RFI'nın yolundan silinemez
    const other = (await call('ali', 'POST', `${base()}/rfis`, { title: 'Başka', question: 'S?' }))
      .body as Rfi;
    expect(
      (await call('admin', 'DELETE', `/rfis/${other.id}/references/${openRef?.id}`)).status,
    ).toBe(404);
    // Ekleyebilen ama bağlamayan (inceleyen) başkasının bağını kaldıramaz; yönetici kaldırır
    const ref2 = (
      await call('mert', 'POST', `/rfis/${rfi.id}/references`, { documentId: open2.id })
    ).body;
    expect((await call('r1', 'DELETE', `/rfis/${rfi.id}/references/${ref2.id}`)).status).toBe(403);
    expect((await call('mert', 'DELETE', `/rfis/${rfi.id}/references/${openRef?.id}`)).status).toBe(
      204,
    );
    expect((await call('mert', 'DELETE', `/rfis/${rfi.id}/references/${ref2.id}`)).status).toBe(
      204,
    );
    expect(
      (await call('mert', 'DELETE', `/rfis/${rfi.id}/references/${secretRef?.id}`)).status,
    ).toBe(404);
    expect(
      (await call('admin', 'DELETE', `/rfis/${rfi.id}/references/${secretRef?.id}`)).status,
    ).toBe(204);
    expect(((await call('admin', 'GET', `/rfis/${rfi.id}`)).body as RfiDetail).references).toEqual(
      [],
    );
  });
});

describe('RFI özel ve zorunlu alanları (3.1e)', () => {
  let paket: string;
  let cizim: string;
  let typeId: string;
  const base3 = () => ({ title: 'Alanlı', question: 'S?', managerId: id('mert') });

  it('özel alan: yalnızca proje yöneticisi; aynı ad 409; liste dışı türde seçenek 400', async () => {
    const list = { name: 'Paket', kind: 'list', options: ['A', 'B'] };
    expect((await call('mert', 'POST', `${base()}/rfi-custom-fields`, list)).status).toBe(403);
    const p = await call('admin', 'POST', `${base()}/rfi-custom-fields`, list);
    expect(p.status).toBe(201);
    paket = p.body.id;
    expect(
      (await call('admin', 'POST', `${base()}/rfi-custom-fields`, { ...list, name: 'paket' }))
        .status,
    ).toBe(409);
    cizim = (
      await call('admin', 'POST', `${base()}/rfi-custom-fields`, { name: 'Çizim no', kind: 'text' })
    ).body.id;
    expect(
      (await call('admin', 'PATCH', `/rfi-custom-fields/${cizim}`, { options: ['x'] })).status,
    ).toBe(400);
    const cfg = (await call('ali', 'GET', `${base()}/rfi-config`)).body as RfiConfig;
    expect(cfg.customFields.map((f) => f.name)).toEqual(['Çizim no', 'Paket']);
  });

  it('tip alanları: başka projenin/olmayan alanı 400; zorunlu alan tipte olmalı', async () => {
    const t = (fields: object) =>
      call('admin', 'POST', `${base()}/rfi-types`, {
        name: `Z-${randomUUID().slice(0, 4)}`,
        workflow: 'default',
        fields,
      });
    expect((await t({ required: [], custom: [randomUUID()] })).status).toBe(400);
    expect((await t({ required: [paket], custom: [] })).status).toBe(400);
    const res = await t({ required: ['dueDate', paket], custom: [paket, cizim] });
    expect(res.status).toBe(201);
    expect(res.body.fields).toEqual({ required: ['dueDate', paket], custom: [paket, cizim] });
    typeId = res.body.id;
  });

  it('değerler doğrulanır; taslak eksikle kaydedilir, gönderim zorunluları ister', async () => {
    const create = (extra: object) =>
      call('ali', 'POST', `${base()}/rfis`, { ...base3(), typeId, ...extra });
    expect((await create({ custom: { [paket]: 'Z' } })).body.error).toBe('invalid_field');
    const other = (
      await call('admin', 'POST', `${base()}/rfi-custom-fields`, {
        name: 'Tipte yok',
        kind: 'text',
      })
    ).body.id;
    expect((await create({ custom: { [other]: 'x' } })).body.error).toBe('invalid_field');
    const direct = await create({ draft: false, custom: { [paket]: 'A' } });
    expect(direct.status).toBe(400);
    expect(direct.body).toMatchObject({ error: 'required_fields' });
    expect(direct.body.message).toContain('Termin');

    let r = (await create({ custom: { [cizim]: 'A-101' } })).body as Rfi;
    expect(r.custom).toEqual({ [cizim]: 'A-101' });
    const sub = await act('ali', r.id, 'submit');
    expect(sub.status).toBe(400);
    expect(sub.body.message).toContain('Termin, Paket');
    r = (
      await call('ali', 'PATCH', `/rfis/${r.id}`, {
        dueDate: '2026-12-31',
        custom: { [paket]: 'B' },
      })
    ).body;
    expect(r.custom).toEqual({ [cizim]: 'A-101', [paket]: 'B' });
    expect((await act('ali', r.id, 'submit')).status).toBe(200);

    // Gönderilmişte zorunlu alan boşaltılamaz; zorunlu olmayan boşaltılır
    expect(
      (await call('mert', 'PATCH', `/rfis/${r.id}`, { custom: { [paket]: null } })).body.error,
    ).toBe('required_fields');
    r = (await call('mert', 'PATCH', `/rfis/${r.id}`, { custom: { [cizim]: null } })).body;
    expect(r.custom).toEqual({ [paket]: 'B' });

    // Tipe sonradan eklenen zorunlu alan, gönderilmiş RFI'nın başka alanlarının düzenlenmesini engellemez
    await call('admin', 'PATCH', `/rfi-types/${typeId}`, {
      fields: { required: ['dueDate', paket, 'category'], custom: [paket, cizim] },
    });
    expect((await call('mert', 'PATCH', `/rfis/${r.id}`, { title: 'Alanlı 2' })).status).toBe(200);
    expect((await call('mert', 'PATCH', `/rfis/${r.id}`, { dueDate: null })).body.error).toBe(
      'required_fields',
    );
    // Pasif alana değer yazılamaz
    await call('admin', 'PATCH', `/rfi-custom-fields/${cizim}`, { active: false });
    expect(
      (await call('mert', 'PATCH', `/rfis/${r.id}`, { custom: { [cizim]: 'x' } })).body.error,
    ).toBe('inactive_field');
  });
});

describe('RFI raporları (3.1e)', () => {
  async function exportFile(who: Who, body: object) {
    const token = await keys.sign({
      sub: `rfi-${run}-${who}`,
      preferred_username: `${who}-${run}`.replace('ö', 'o'),
      email: email(who),
      email_verified: true,
    });
    const res = await app.inject({
      method: 'POST',
      url: `${base()}/rfis/export`,
      headers: { authorization: `Bearer ${token}` },
      payload: body as Record<string, unknown>,
    });
    return { status: res.statusCode, headers: res.headers, bytes: res.rawPayload };
  }
  async function pdfText(bytes: Buffer) {
    const pdfjs = await import('pdfjs-dist/legacy/build/pdf.mjs');
    const doc = await pdfjs.getDocument({ data: new Uint8Array(bytes) }).promise;
    let text = '';
    for (let p = 1; p <= doc.numPages; p++) {
      const content = await (await doc.getPage(p)).getTextContent();
      text += content.items.map((i) => ('str' in i ? i.str : '')).join(' ') + '\n';
    }
    return text;
  }

  it("XLSX: görünen tüm RFI'lar, özel alan sütunu, formül etkisizleştirilir", async () => {
    await call('ali', 'POST', `${base()}/rfis`, {
      title: '=HYPERLINK("http://x")',
      question: 'S?',
    });
    const res = await exportFile('admin', { format: 'xlsx', title: 'Haftalık RFI' });
    expect(res.status).toBe(200);
    expect(res.headers['content-disposition']).toContain(
      "filename*=UTF-8''Haftal%C4%B1k%20RFI.xlsx",
    );
    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load(res.bytes as unknown as ArrayBuffer);
    const ws = wb.getWorksheet('RFI');
    const header = (ws?.getRow(1).values as unknown[]).slice(1);
    expect(header).toEqual(expect.arrayContaining(['Resmi yanıt', 'Top kimde', 'Paket']));
    const list = (await call('admin', 'GET', `${base()}/rfis`)).body.items as Rfi[];
    expect((ws?.rowCount ?? 0) - 1).toBe(list.length);
    const titles = (ws?.getColumn(2).values as unknown[]).slice(2);
    expect(titles).toContain('\'=HYPERLINK("http://x")');
    expect((await exportFile('admin', { format: 'xlsx', layout: 'detail' })).status).toBe(400);
  });

  it('PDF: kişi yalnızca görebildiklerini alır; ayrıntıda resmi yanıt ve yanıtlar', async () => {
    const göz = await pdfText(
      (await exportFile('göz', { format: 'pdf', options: { cover: false } })).bytes,
    );
    // Kapalılar (ayar açık) görünür; #1 önceki testte yeniden açıldı, açık olanlar görünmez
    expect(göz).toContain('Cephe');
    expect(göz).not.toContain('Kolon donatısı');
    expect(göz).not.toContain('Alanlı');
    expect(göz).not.toContain('HYPERLINK');
    const first = (await call('admin', 'GET', `${base()}/rfis`)).body.items.find(
      (r: Rfi) => r.number === 1,
    ) as Rfi;
    const detail = await pdfText(
      (
        await exportFile('admin', {
          format: 'pdf',
          layout: 'detail',
          ids: [first.id],
          title: 'Ayrıntı',
        })
      ).bytes,
    );
    expect(detail).toMatch(/RFI sayısı: 1\n|RFI sayısı: 1 /);
    expect(detail).not.toContain('Cephe');
    expect(detail).toContain('RFI #1 Kolon donatısı');
    expect(detail).toContain('Ø8/10 sıklaştırma');
    expect(detail).toContain('Bence 10 cm');
    const bare = await pdfText(
      (
        await exportFile('admin', {
          format: 'pdf',
          layout: 'detail',
          ids: [first.id],
          options: { responses: false },
        })
      ).bytes,
    );
    expect(bare).not.toContain('Bence 10 cm');
    const none = await pdfText((await exportFile('yok', { format: 'pdf' })).bytes);
    expect(none).toContain('RFI sayısı: 0');
    const log = await db.auditLog.findFirst({
      where: { projectId: project.id, action: 'rfi.export', actorId: id('göz') },
    });
    expect(log?.data).toMatchObject({ format: 'pdf', layout: 'summary' });
  });
});

describe('RFI işlem kaydı', () => {
  it('eylemler RFI kategorisinde', async () => {
    const log = await call('admin', 'GET', `${base()}/activity?categories=rfis`);
    const labels = (log.body.items as { label: string }[]).map((i) => i.label);
    expect(labels).toContain('RFI oluşturuldu');
    expect(labels).toContain('RFI durumu değişti');
    expect(labels).toContain('RFI yanıtlandı');
    expect(labels).toContain("RFI'ya dosya bağlandı");
  });
});
