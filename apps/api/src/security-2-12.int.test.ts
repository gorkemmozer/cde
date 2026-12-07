// Dilim 2.12 güvenlik denetimi bulgularının regresyon testleri (docs/denetim/2.12-guvenlik-denetimi.md).
// Denetçinin doğrulama testleri; düzeltmeden sonra beklentiler ters çevrildi.
import { randomUUID } from 'node:crypto';
import type { DocumentItem, Issue, IssueConfig, Project } from '@cde/shared';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { buildApp } from './app.js';
import { createHeavyGate } from './http/heavy.js';
import { writeBcf, type BcfTopic } from './bcf/bcf.js';
import { loadConfig } from './config.js';
import { createInfraDeps } from './infra/deps.js';
import { AUDIENCE, createTestKeys, ISSUER } from './test/helpers.js';

const infra = createInfraDeps(loadConfig());
const db = infra.prisma;
const run = randomUUID().slice(0, 8);
let keys: Awaited<ReturnType<typeof createTestKeys>>;
let app: ReturnType<typeof buildApp>;

type Who = 'admin' | 'admin2' | 'can' | 'mert';
const userId: Partial<Record<Who, string>> = {};
const id = (who: Who) => userId[who] ?? '';
const email = (who: Who) => `${who}-${run}@au.test`;
type Method = 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';

async function token(who: Who) {
  return keys.sign({
    sub: `au-${run}-${who}`,
    preferred_username: `${who}-${run}`,
    name: `${who} ${run}`,
    email: email(who),
    email_verified: true,
    realm_access: { roles: who.startsWith('admin') ? ['project-creator'] : [] },
  });
}
async function call(who: Who, method: Method, url: string, payload?: object) {
  const res = await app.inject({
    method,
    url,
    headers: { authorization: `Bearer ${await token(who)}` },
    ...(payload ? { payload: payload as Record<string, unknown> } : {}),
  });
  return { status: res.statusCode, body: res.body ? res.json() : undefined };
}
async function upload(folderId: string, fileName: string, data: Buffer) {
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
  ).body as DocumentItem;
}

let project: Project;
let model: DocumentItem;
let secretPdf: DocumentItem;
let typeA = '';
let typeB = '';
const b64 = (bytes: Uint8Array) => Buffer.from(bytes).toString('base64');

beforeAll(async () => {
  keys = await createTestKeys();
  app = buildApp({
    ...infra.deps,
    auth: { issuer: ISSUER, audience: AUDIENCE, getKey: keys.getKey },
  });
  for (const who of ['admin', 'admin2', 'can', 'mert'] as const)
    userId[who] = (await call(who, 'GET', '/me')).body.id;
  project = (await call('admin', 'POST', '/projects', { name: 'Denetim', code: `AU-${run}` })).body;
  for (const who of ['admin2', 'can', 'mert'] as const)
    await call('admin', 'POST', `/projects/${project.id}/members`, { email: email(who) });
  const open = (
    await call('admin', 'POST', '/folders', { parentId: project.rootFolderId, name: 'Acik' })
  ).body;
  const secret = (
    await call('admin', 'POST', '/folders', { parentId: project.rootFolderId, name: 'Gizli' })
  ).body;
  // can: yalnızca "Acik" klasörünü görür; mert: kökü görür (modeli görmesi için)
  await call('admin', 'PUT', `/folders/${open.id}/permissions`, {
    principalType: 'member',
    principalId: id('can'),
    level: 'view',
  });
  await call('admin', 'PUT', `/folders/${project.rootFolderId}/permissions`, {
    principalType: 'member',
    principalId: id('mert'),
    level: 'view',
  });
  const cfg = (await call('admin', 'GET', `/projects/${project.id}/issue-config`))
    .body as IssueConfig;
  const types = cfg.categories.flatMap((c) => c.types);
  typeA = types[0]?.id ?? '';
  typeB = types[1]?.id ?? '';
  const perms = `/projects/${project.id}/tools/issues/permissions`;
  await call('admin', 'PUT', perms, {
    principalType: 'member',
    principalId: id('can'),
    level: 'full',
  });
  // mert: "Sorunları yönet", ama yalnızca A tipini görür (2.6b)
  await call('admin', 'PUT', perms, {
    principalType: 'member',
    principalId: id('mert'),
    level: 'manage',
    issueTypes: [typeA],
  });
  model = await upload(project.rootFolderId, 'model.ifc', Buffer.from(`ISO-10303-21; ${run}`));
  secretPdf = await upload(secret.id, 'GIZLI-ihale-plani.pdf', Buffer.from(`%PDF-1.4 ${run}`));
});

afterAll(async () => {
  const ids = Object.values(userId);
  await db.project.deleteMany({ where: { createdById: { in: ids } } });
  await db.auditLog.deleteMany({ where: { actorId: { in: ids } } });
  await db.user.deleteMany({ where: { id: { in: ids } } });
  await app.close();
  await infra.close();
});

describe('Bulgu 3: yerleşim etkinliği gizli klasördeki dosyanın adını göstermez', () => {
  it('klasörü göremeyen ad görmez, gören görür; eski metinli kayıt herkese gizli', async () => {
    const issue = (
      await call('admin', 'POST', `/projects/${project.id}/issues`, {
        title: 'Pinli',
        typeId: typeA,
      })
    ).body as Issue;
    const patch = await call('admin', 'PATCH', `/issues/${issue.id}`, {
      placement: { kind: 'pdf', versionId: secretPdf.latestVersion.id, page: 1, x: 0.5, y: 0.5 },
    });
    expect(patch.status).toBe(200);
    const seen = await call('can', 'GET', `/issues/${issue.id}`);
    expect(seen.status).toBe(200);
    expect(seen.body.issue.placementHidden).toBe(true); // yerleşim gizli…
    const leak = JSON.stringify(seen.body.activity);
    expect(leak).not.toContain('GIZLI-ihale-plani');
    expect(seen.body.activity.some((a: { data: { hidden?: boolean } }) => a.data.hidden)).toBe(
      true,
    );
    const own = JSON.stringify((await call('admin', 'GET', `/issues/${issue.id}`)).body.activity);
    expect(own).toContain('GIZLI-ihale-plani.pdf v1 s.1');
    // Düzeltme öncesi biçim (yalnızca metin): kimin baktığına bakılmaksızın gizlenir
    await db.recordActivity.create({
      data: {
        recordId: issue.id,
        actorId: id('admin'),
        kind: 'field',
        data: { field: 'placement', from: null, to: 'ESKI-gizli.pdf v1 s.1' },
      },
    });
    const legacy = JSON.stringify(
      (await call('admin', 'GET', `/issues/${issue.id}`)).body.activity,
    );
    expect(legacy).not.toContain('ESKI-gizli');
  });
});

describe('Bulgu 1: BCF içe aktarma yalnızca görünen ve düzenlenebilen Issue’yu günceller', () => {
  it('tipi görünmeyen Issue: önizleme varlığını söylemez, içe aktarma reddeder', async () => {
    const hidden = (
      await call('admin', 'POST', `/projects/${project.id}/issues`, {
        title: 'Gizli tip kaydı',
        typeId: typeB,
        description: 'özgün',
      })
    ).body as Issue;
    expect((await call('mert', 'GET', `/issues/${hidden.id}`)).status).toBe(404);
    const topic: BcfTopic = {
      guid: hidden.id,
      type: 'Issue',
      status: 'Closed',
      title: 'Üzerine yazıldı',
      priority: null,
      index: null,
      labels: [],
      creationDate: new Date(),
      creationAuthor: 'x',
      modifiedDate: null,
      dueDate: null,
      assignedTo: null,
      description: 'değiştirildi',
      comments: [{ guid: randomUUID(), date: new Date(), author: 'x', text: 'enjekte yorum' }],
      viewpoints: [],
      documents: [],
    };
    const file = b64(writeBcf([topic], '2.1'));
    const pre = await call('mert', 'POST', `/versions/${model.latestVersion.id}/bcf/preview`, {
      file,
    });
    expect(pre.body.topics[0].existing).toBeNull();
    expect(pre.body.topics[0].error).toContain('çakışıyor');
    const imp = await call('mert', 'POST', `/versions/${model.latestVersion.id}/bcf/import`, {
      file,
      topics: [hidden.id],
    });
    expect(imp.body.updated).toEqual([]);
    expect(imp.body.created).toEqual([]);
    expect(imp.body.failed[0].message).toContain('çakışıyor');
    const after = (await call('admin', 'GET', `/issues/${hidden.id}`)).body;
    expect(after.issue.title).toBe('Gizli tip kaydı');
    expect(after.issue.status).toBe('open');
    expect(JSON.stringify(after.activity)).not.toContain('enjekte yorum');
  });

  it('taslağın durumu BCF ile değişmez (yayımlamadan kapatılamaz)', async () => {
    const draft = (
      await call('admin', 'POST', `/projects/${project.id}/issues`, {
        title: 'Taslak',
        typeId: typeA,
        draft: true,
      })
    ).body as Issue;
    const topic: BcfTopic = {
      guid: draft.id,
      type: 'Issue',
      status: 'Closed',
      title: 'Taslak',
      priority: null,
      index: null,
      labels: [],
      creationDate: new Date(),
      creationAuthor: 'x',
      modifiedDate: null,
      dueDate: null,
      assignedTo: null,
      description: null,
      comments: [],
      viewpoints: [],
      documents: [],
    };
    const imp = await call('mert', 'POST', `/versions/${model.latestVersion.id}/bcf/import`, {
      file: b64(writeBcf([topic], '2.1')),
      topics: [draft.id],
    });
    expect(imp.body.updated).toEqual([draft.id]);
    const row = await db.record.findUniqueOrThrow({ where: { id: draft.id } });
    expect(row.status).toBe('draft');
    expect(row.publishedAt).toBeNull();
  });
});

// Bulgu 2 (BCF zip bombası): birim testi bcf/bcf.test.ts

describe('Bulgu 5: son yönetici denetimi eşzamanlı isteklerde de geçerli', () => {
  it('iki yönetici aynı anda birbirini düşürünce biri reddedilir, proje yöneticisiz kalmaz', async () => {
    let zero = 0;
    for (let i = 0; i < 10; i++) {
      const p = (
        await call('admin', 'POST', '/projects', { name: `Yarış ${i}`, code: `AR${i}-${run}` })
      ).body as Project;
      await call('admin', 'POST', `/projects/${p.id}/members`, {
        email: email('admin2'),
        isAdmin: true,
      });
      const [a, b] = await Promise.all([
        call('admin', 'PATCH', `/projects/${p.id}/members/${id('admin2')}`, { isAdmin: false }),
        call('admin2', 'PATCH', `/projects/${p.id}/members/${id('admin')}`, { isAdmin: false }),
      ]);
      const admins = await db.projectMember.count({ where: { projectId: p.id, isAdmin: true } });
      if (admins === 0) zero++;
      expect([a.status, b.status].sort()).toEqual(
        a.status === 409 || b.status === 409 ? [200, 409] : [200, 403],
      );
    }
    expect(zero).toBe(0);
  }, 60_000);
});

describe('Bulgu 8: issue-config ve issue-types yalnızca görünen tipleri verir', () => {
  it('tipe göre kısıtlı kişi yalnızca görebildiği tipi görür; yönetici hepsini', async () => {
    const cfg = (await call('mert', 'GET', `/projects/${project.id}/issue-config`))
      .body as IssueConfig;
    const ids = cfg.categories.flatMap((c) => c.types.map((t) => t.id));
    expect(ids).toEqual([typeA]);
    const types = (await call('mert', 'GET', `/projects/${project.id}/issue-types`)).body as {
      types: { id: string }[];
    }[];
    expect(types.flatMap((c) => c.types.map((t) => t.id))).toEqual([typeA]);
    const all = (await call('admin', 'GET', `/projects/${project.id}/issue-config`))
      .body as IssueConfig;
    expect(all.categories.flatMap((c) => c.types).length).toBeGreaterThan(1);
  });
});

describe('Bulgu 6: aynı yüklemenin eşzamanlı tamamlanması tek sonuç verir', () => {
  it('Issue eki: iki istek aynı anda tamamlarsa', async () => {
    const issue = (
      await call('admin', 'POST', `/projects/${project.id}/issues`, {
        title: 'Ekli',
        typeId: typeA,
      })
    ).body as Issue;
    let doubles = 0;
    for (let i = 0; i < 5; i++) {
      const data = Buffer.from(`ek ${i} ${run}`);
      const start = await call('admin', 'POST', `/issues/${issue.id}/attachments/uploads`, {
        fileName: `ek-${i}.txt`,
        sizeBytes: data.length,
      });
      const parts = await call('admin', 'POST', `/uploads/${start.body.uploadId}/parts`, {
        partNumbers: [1],
      });
      const put = await fetch(parts.body.parts[0].url, { method: 'PUT', body: data });
      const body = { parts: [{ partNumber: 1, etag: put.headers.get('etag') ?? '' }] };
      const [a, b] = await Promise.all([
        call('admin', 'POST', `/uploads/${start.body.uploadId}/complete`, body),
        call('admin', 'POST', `/uploads/${start.body.uploadId}/complete`, body),
      ]);
      const n = await db.recordAttachment.count({
        where: { recordId: issue.id, name: `ek-${i}.txt` },
      });
      if (n > 1) doubles++;
      expect([a.status, b.status].sort()).toEqual([201, 409]);
    }
    expect(doubles).toBe(0);
  }, 60_000);

  it('dosya: iki istek aynı anda tamamlarsa', async () => {
    let doubles = 0;
    for (let i = 0; i < 5; i++) {
      const data = Buffer.from(`dosya ${i} ${run}`);
      const start = await call('admin', 'POST', `/folders/${project.rootFolderId}/uploads`, {
        fileName: `cift-${i}.txt`,
        sizeBytes: data.length,
      });
      const parts = await call('admin', 'POST', `/uploads/${start.body.uploadId}/parts`, {
        partNumbers: [1],
      });
      const put = await fetch(parts.body.parts[0].url, { method: 'PUT', body: data });
      const body = { parts: [{ partNumber: 1, etag: put.headers.get('etag') ?? '' }] };
      const [a, b] = await Promise.all([
        call('admin', 'POST', `/uploads/${start.body.uploadId}/complete`, body),
        call('admin', 'POST', `/uploads/${start.body.uploadId}/complete`, body),
      ]);
      const n = await db.version.count({
        where: { document: { projectId: project.id, name: `cift-${i}.txt` } },
      });
      if (n > 1) doubles++;
      expect([a.status, b.status].sort()).toEqual([201, 409]);
    }
    expect(doubles).toBe(0);
  }, 60_000);
});

describe('Bulgu 11: BCF eklerinin adları temizlenir', () => {
  it('"..", çift yönlü karakter ve denetim karakteri içeren adlar güvenli ada çevrilir', async () => {
    const guid = randomUUID();
    const topic: BcfTopic = {
      guid,
      type: 'Issue',
      status: 'Open',
      title: 'Ekli konu',
      priority: null,
      index: null,
      labels: [],
      creationDate: new Date(),
      creationAuthor: 'x',
      modifiedDate: null,
      dueDate: null,
      assignedTo: null,
      description: null,
      comments: [],
      viewpoints: [],
      documents: [
        { name: '..', bytes: Buffer.from('a') },
        { name: 'a‮gpj.exe', bytes: Buffer.from('b') },
      ],
    };
    const imp = await call('admin', 'POST', `/versions/${model.latestVersion.id}/bcf/import`, {
      file: b64(writeBcf([topic], '3.0')),
      topics: [guid],
      typeId: typeA,
    });
    expect(imp.body.created).toHaveLength(1);
    const names = (
      await db.recordAttachment.findMany({ where: { recordId: imp.body.created[0] } })
    ).map((a) => a.name);
    expect(names.sort()).toEqual(['_', 'agpj.exe']);
  });
});

describe('Bulgu 4: ağır işlemler kapıdan geçer', () => {
  it('kapı doluyken rapor, BCF önizleme ve PDF indirme 429; PDF bileti harcanmaz', async () => {
    // Kişi başına sınırı 0 olan kapı: her ağır istek "dolu" görür
    const busy = buildApp({
      ...infra.deps,
      auth: { issuer: ISSUER, audience: AUDIENCE, getKey: keys.getKey },
      heavy: createHeavyGate({ perUser: 0 }),
    });
    try {
      const callBusy = async (method: Method, url: string, payload?: object) => {
        const res = await busy.inject({
          method,
          url,
          headers: { authorization: `Bearer ${await token('admin')}` },
          ...(payload ? { payload: payload as Record<string, unknown> } : {}),
        });
        return { status: res.statusCode, body: res.json() };
      };
      const exp = await callBusy('POST', `/projects/${project.id}/issues/export`, {
        format: 'xlsx',
        title: 'Rapor',
      });
      expect(exp.status).toBe(429);
      expect(exp.body.error).toBe('busy');
      const topic: BcfTopic = {
        guid: randomUUID(),
        type: 'Issue',
        status: 'Open',
        title: 'x',
        priority: null,
        index: null,
        labels: [],
        creationDate: new Date(),
        creationAuthor: 'x',
        modifiedDate: null,
        dueDate: null,
        assignedTo: null,
        description: null,
        comments: [],
        viewpoints: [],
        documents: [],
      };
      const pre = await callBusy('POST', `/versions/${model.latestVersion.id}/bcf/preview`, {
        file: b64(writeBcf([topic], '2.1')),
      });
      expect(pre.status).toBe(429);
      // Bilet normal uygulamadan alınır; dolu kapıda 429, sonra normal uygulamada kullanılabilir
      const ticket = await call('admin', 'POST', `/projects/${project.id}/pdf-exports`, {
        documentIds: [secretPdf.id],
        options: {
          publishedMarkups: true,
          unpublishedMarkups: false,
          publishedIssues: true,
          unpublishedIssues: false,
        },
      });
      expect(ticket.status).toBe(201);
      const first = await busy.inject({ method: 'GET', url: ticket.body.path });
      expect(first.statusCode).toBe(429);
      const second = await app.inject({ method: 'GET', url: ticket.body.path });
      expect([200, 422]).toContain(second.statusCode); // bilet harcanmamıştı (örnek PDF bozuk: 422)
    } finally {
      await busy.close();
    }
  });
});
