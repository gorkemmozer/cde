// Proje ayarları (dilim 2.11b, ADR 0027; Forma/ACC proje ayarları): numara, tür, adres, saat dilimi,
// başlangıç/bitiş, görsel. Saat dilimi tarih gösterimi ve gün sınırları (işlem kaydı, damga) için.
import { z } from 'zod';

export const PROJECT_TYPES = [
  'commercial',
  'residential',
  'hospitality',
  'healthcare',
  'education',
  'infrastructure',
  'industrial',
  'public',
  'mixed',
  'other',
] as const;
export const projectTypeSchema = z.enum(PROJECT_TYPES);
export type ProjectType = z.infer<typeof projectTypeSchema>;
export const PROJECT_TYPE_LABELS: Record<ProjectType, string> = {
  commercial: 'Commercial',
  residential: 'Residential',
  hospitality: 'Hotel and hospitality',
  healthcare: 'Healthcare',
  education: 'Education',
  infrastructure: 'Infrastructure',
  industrial: 'Industrial',
  public: 'Public',
  mixed: 'Mixed use',
  other: 'Other',
};

export const DEFAULT_TIME_ZONE = 'Europe/Istanbul';

/** IANA saat dilimi mi (çalışma ortamının bildiği) */
export function isTimeZone(tz: string): boolean {
  try {
    new Intl.DateTimeFormat('en-US', { timeZone: tz }).format(0);
    return /^[A-Za-z_]+(\/[A-Za-z0-9_+-]+)*$/.test(tz);
  } catch {
    return false;
  }
}
export const timeZoneSchema = z.string().max(64).refine(isTimeZone, 'Invalid time zone');

/** Seçim listesi: ortamın bildiği saat dilimleri (Türkiye başta) */
export function timeZoneOptions(): string[] {
  const all =
    typeof Intl.supportedValuesOf === 'function' ? Intl.supportedValuesOf('timeZone') : [];
  return [DEFAULT_TIME_ZONE, 'UTC', ...all.filter((z) => z !== DEFAULT_TIME_ZONE && z !== 'UTC')];
}

/** Verilen anda saat diliminin UTC'den farkı (ms) */
export function zoneOffsetMs(at: Date, timeZone: string): number {
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat('en-US', {
      timeZone,
      hourCycle: 'h23',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
    })
      .formatToParts(at)
      .map((p) => [p.type, p.value]),
  );
  const local = Date.UTC(
    Number(parts.year),
    Number(parts.month) - 1,
    Number(parts.day),
    Number(parts.hour),
    Number(parts.minute),
    Number(parts.second),
  );
  return local - (at.getTime() - at.getMilliseconds());
}

/** "YYYY-MM-DD" gününün saat dilimindeki başlangıcı (UTC anı); yaz saati geçişinde de doğru */
export function zonedDayStart(day: string, timeZone: string): Date {
  const [y, m, d] = day.split('-').map(Number) as [number, number, number];
  const guess = Date.UTC(y, m - 1, d);
  const first = guess - zoneOffsetMs(new Date(guess), timeZone);
  return new Date(guess - zoneOffsetMs(new Date(first), timeZone));
}

const text = (max: number) => z.string().trim().max(max);
const optionalText = (max: number) => text(max).nullable();
const day = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Date must be in YYYY-MM-DD format');

export const projectAddressSchema = z.object({
  line: optionalText(300),
  city: optionalText(100),
  region: optionalText(100),
  postalCode: optionalText(20),
  country: optionalText(100),
});
export type ProjectAddress = z.infer<typeof projectAddressSchema>;
export const EMPTY_ADDRESS: ProjectAddress = {
  line: null,
  city: null,
  region: null,
  postalCode: null,
  country: null,
};

/** Ayar güncellemesi: verilmeyen alan değişmez (varsayılansız) */
export const updateProjectSchema = z
  .object({
    name: text(200).min(1, 'Project name is required'),
    code: z
      .string()
      .trim()
      .toUpperCase()
      .regex(/^[A-Z0-9][A-Z0-9-]{1,29}$/, 'Code: 2–30 characters, letters, digits and hyphens'),
    description: optionalText(2000),
    type: projectTypeSchema.nullable(),
    address: projectAddressSchema,
    timeZone: timeZoneSchema,
    startDate: day.nullable(),
    endDate: day.nullable(),
    /** Proje genelinde e-posta bildirimleri; kapalıyken yalnızca zil */
    emailNotifications: z.boolean(),
  })
  .partial()
  .refine((b) => Object.values(b).some((v) => v !== undefined), 'No changes');
export type UpdateProjectInput = z.infer<typeof updateProjectSchema>;

/** Başlangıç bitişten sonra olamaz (biri yoksa denetlenmez) */
export const datesInOrder = (start: string | null, end: string | null) =>
  !start || !end || start <= end;

// --- Görsel ---

export const PROJECT_IMAGE_MAX_BYTES = 2 * 1024 * 1024;
export const PROJECT_IMAGE_TYPES = {
  'image/png': 'png',
  'image/jpeg': 'jpg',
  'image/webp': 'webp',
} as const;
export type ProjectImageType = keyof typeof PROJECT_IMAGE_TYPES;

/** İçerik türü istemciden alınmaz: dosyanın ilk baytlarından (PNG, JPEG, WebP) */
export function sniffImageType(bytes: Uint8Array): ProjectImageType | null {
  const b = (i: number) => bytes[i] ?? -1;
  if (b(0) === 0x89 && b(1) === 0x50 && b(2) === 0x4e && b(3) === 0x47) return 'image/png';
  if (b(0) === 0xff && b(1) === 0xd8 && b(2) === 0xff) return 'image/jpeg';
  const ascii = (from: number, to: number) =>
    String.fromCharCode(...Array.from(bytes.subarray(from, to)));
  if (ascii(0, 4) === 'RIFF' && ascii(8, 12) === 'WEBP') return 'image/webp';
  return null;
}

export const uploadProjectImageSchema = z.object({
  /** base64; çözülmüş boyut en çok 2 MB */
  data: z.string().max(Math.ceil((PROJECT_IMAGE_MAX_BYTES * 4) / 3) + 8),
});
