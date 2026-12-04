/**
 * Original text for generated fixtures. Topics mix scripts, directions, combining marks,
 * emoji sequences and XML/HTML-sensitive characters (PLAN.md 4.2: Unicode and long labels).
 */

export const TOPICS: readonly string[] = [
  'Billing',
  'Kundenservice',
  '請求処理',
  'مدفوعات',
  '👩‍💻 Developer portal',
  'Заказы',
  'R&D <Labs>',
  'Naïve café ☕',
  'תשלומים',
  'Cafe\u0301 orders',
  'Claims',
  'Facturación',
  '고객 지원',
  'Δικτύωση',
  'भुगतान सेवा',
  'Ops "night" shift',
  'Enrolment',
  'Réclamations',
  'Søknadsbehandling',
  'Überweisungen',
  '在庫管理',
  'Ñandú logística',
  'Çağrı merkezi',
  'Łańcuch dostaw',
  'Žádosti',
  'Ærø ferries',
  'İade süreci',
  'Logistics',
  'Payroll',
  'Procurement',
];

/** Appended to some names to produce long labels (wrapping, truncation, export escaping). */
export const LONG_TAILS: readonly string[] = [
  'handles every request that arrives through the partner channel, including late corrections, reversals and the yearly audit sample',
  'zuständig für die Abstimmung zwischen Fachbereich, Rechenzentrum und externem Dienstleister während der Übergangsphase',
  'cubre la conciliación diaria, los reembolsos parciales y la notificación automática a los clientes afectados por incidencias',
  '包括所有合作伙伴渠道的请求、更正、撤销以及年度审计抽样，并在过渡阶段与外部服务提供商协调',
];

/** One very long label with an unbroken compound word (hard line breaks in label wrapping). */
export const VERY_LONG_LABEL =
  'Donaudampfschifffahrtselektrizitätenhauptbetriebswerkbauunterbeamtengesellschaft registry — ' +
  'a deliberately long element name that keeps going so that every surface has to wrap, clip or truncate it: ' +
  'the modeler canvas, the inspector, the palette search, exported SVG and PNG, the offline viewer and the exchange file. ' +
  'It mixes scripts (Ελληνικά, русский, العربية, עברית, 日本語, 한국어), emoji (🚢 👩‍💻) and symbols (≤ ≥ → ✓ € ½) on purpose.';

export const OWNERS: readonly string[] = ['Finance', 'IT Operations', 'Säljavdelningen', '営業部', 'Équipe données', 'Ops "night" shift', 'R&D <Labs>', 'Platform team'];

export const CLASSIFICATIONS: readonly string[] = ['public', 'internal', 'confidential', 'restricted'];

export const LIFECYCLES: readonly string[] = ['active', 'phase-out', 'planned', 'tolerate'];

export const SITES: readonly string[] = ['Zürich site', 'São Paulo campus', 'Øresund data centre', '東京オフィス', 'Kraków hub', 'Nairobi branch', 'Montréal lab', 'Reykjavík edge'];

export const RELATIONSHIP_LABELS: Partial<Record<string, readonly string[]>> = {
  serving: ['supports', 'serves', 'unterstützt', 'サポート'],
  flow: ['order data', 'Überweisungsdaten', 'данные заказа', 'إشعار'],
  triggering: ['starts', 'on completion', 'déclenche', 'トリガー'],
  access: ['reads', 'updates', 'liest', 'écrit'],
  realization: ['implements', 'realisiert'],
  assignment: ['performs', 'führt aus'],
  influence: ['drives', 'beeinflusst'],
};

const SENTENCES: readonly string[] = [
  'Owned by the area lead; reviewed every quarter.',
  'Volumes peak at month end and during the enrolment window.',
  'Die Verantwortung liegt beim Fachbereich; der Betrieb erfolgt im Rechenzentrum.',
  'Les incidents sont suivis dans l’outil de gestion des services.',
  'データは毎晩バックアップされ、30日間保持されます。',
  'Срок хранения записей — пять лет.',
  'Changes go through the architecture board before release.',
  'Use <b>no</b> markup here: text such as </script> and & must stay inert in every export.',
];

/** Deterministic multi-sentence documentation; `paragraphs` > 1 gives long text. */
export function documentationText(subject: string, start: number, paragraphs = 1): string {
  const out: string[] = [];
  for (let p = 0; p < paragraphs; p++) {
    const parts = [`${subject}:`];
    for (let i = 0; i < 3; i++) parts.push(SENTENCES[(start + p * 3 + i) % SENTENCES.length]);
    out.push(parts.join(' '));
  }
  return out.join('\n\n');
}
