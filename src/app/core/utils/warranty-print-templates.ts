import { quoteMoney } from '../services/order-quotes';

export type ExitChecklistItemStatus = 'checked' | 'attention' | 'untested';

export interface ExitChecklistItem {
  label: string;
  status: ExitChecklistItemStatus;
  notes: string | null;
}

export const exitChecklistCategories = ['Celular', 'Tablet', 'Notebook', 'Outro'] as const;

const defaultItemsByCategory: Record<string, readonly string[]> = {
  Celular: [
    'Estado visual, lacres e garantia',
    'Tela, brilho e sensibilidade ao toque',
    'Carregamento e conector',
    'Alto-falante, microfone e áudio',
    'Câmeras frontal e traseira',
    'Wi-Fi, rede móvel e Bluetooth',
    'Botões físicos e biometria',
  ],
  Tablet: [
    'Estado visual, lacres e garantia',
    'Tela, brilho e sensibilidade ao toque',
    'Carregamento e bateria',
    'Áudio e microfone',
    'Câmeras',
    'Wi-Fi e Bluetooth',
    'Botões físicos',
  ],
  Notebook: [
    'Estado visual, carcaça e dobradiças',
    'Tela e imagem',
    'Teclado e touchpad',
    'Fonte, bateria e carregamento',
    'Portas USB, HDMI e áudio',
    'Wi-Fi, Bluetooth e webcam',
    'Sistema e temperatura',
  ],
  Outro: [
    'Estado visual, lacres e garantia',
    'Funcionamento principal conferido',
    'Alimentação e cabos/conectores',
    'Acessórios devolvidos ao cliente',
  ],
};

export function defaultExitChecklistItems(category: string): string[] {
  const key = Object.keys(defaultItemsByCategory).find(
    (name) => name.toLowerCase() === category.trim().toLowerCase(),
  );
  return [...(defaultItemsByCategory[key ?? 'Celular'] ?? defaultItemsByCategory['Celular'])];
}

export function mergeExitChecklistItems(
  category: string,
  companyItems: ReadonlyArray<{ label: string }>,
  savedItems?: ReadonlyArray<ExitChecklistItem> | null,
): ExitChecklistItem[] {
  const byKey = new Map<string, ExitChecklistItem>();
  if (savedItems?.length) {
    for (const item of savedItems) {
      const clean = item.label.trim();
      if (!clean) continue;
      byKey.set(clean.toLowerCase(), {
        label: clean,
        status: item.status,
        notes: item.notes ?? null,
      });
    }
  }

  const orderedLabels = [
    ...defaultExitChecklistItems(category),
    ...companyItems.map((item) => item.label.trim()).filter(Boolean),
  ];

  const result: ExitChecklistItem[] = [];
  const seen = new Set<string>();

  for (const label of orderedLabels) {
    const key = label.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    const existing = byKey.get(key);
    result.push(
      existing ?? {
        label,
        status: 'checked',
        notes: null,
      },
    );
  }

  if (savedItems?.length) {
    for (const item of savedItems) {
      const key = item.label.trim().toLowerCase();
      if (!key || seen.has(key)) continue;
      seen.add(key);
      result.push({
        label: item.label.trim(),
        status: item.status,
        notes: item.notes ?? null,
      });
    }
  }

  return result;
}

export function countExitChecklist(items: readonly ExitChecklistItem[]): {
  checked: number;
  attention: number;
  untested: number;
} {
  let checked = 0;
  let attention = 0;
  let untested = 0;
  for (const item of items) {
    if (item.status === 'checked') checked++;
    else if (item.status === 'attention') attention++;
    else untested++;
  }
  return { checked, attention, untested };
}

export function defaultWarrantyWindow(startDate: string, days = 90): {
  startsOn: string;
  endsOn: string;
} {
  const base = /^\d{4}-\d{2}-\d{2}$/.test(startDate)
    ? new Date(`${startDate}T12:00:00Z`)
    : new Date();
  const startsOn = base.toISOString().slice(0, 10);
  const end = new Date(base.getTime());
  end.setUTCDate(end.getUTCDate() + days);
  return { startsOn, endsOn: end.toISOString().slice(0, 10) };
}

export function defaultWarrantyCoverage(
  orderItems: ReadonlyArray<{ description: string }>,
  problemDescription: string,
): string {
  const services = orderItems
    .map((item) => item.description.trim())
    .filter(Boolean)
    .join(', ');
  const target = services || problemDescription.trim() || 'serviço executado nesta ordem';
  return `Garantia legal de 90 dias referente exclusivamente a: ${target}. Não cobre mau uso, quedas, oxidação/líquidos, violação de lacres ou intervenção de terceiros.`;
}

export interface WarrantyPrintPayload {
  companyName: string;
  orderNumber: number;
  createdAt: string;
  pickedUpAt: string | null;
  clientName: string | null;
  clientPhone: string | null;
  clientDocument: string | null;
  deviceModel: string | null;
  problemDescription: string;
  finalReport: string | null;
  items: ReadonlyArray<{
    description: string;
    quantity: number;
    unit_price_cents: number;
  }>;
  subtotalCents: number | null;
  discountCents: number;
  totalCents: number | null;
  receivedCents: number;
  giftDescription: string | null;
  responsibleName: string | null;
  warrantyStartsOn: string;
  warrantyEndsOn: string;
  warrantyCoverage: string;
  warrantyUrl: string | null;
  checklistCategory: string;
  checklistItems: ReadonlyArray<ExitChecklistItem>;
  customerSignatureSvg: string | null;
  photoUrls: ReadonlyArray<{ label: string; url: string }>;
}

function escapeHtml(value: string | null | undefined): string {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function formatDateBr(isoDateOrTimestamp: string | null | undefined): string {
  if (!isoDateOrTimestamp) return '—';
  if (/^\d{4}-\d{2}-\d{2}$/.test(isoDateOrTimestamp)) {
    const [y, m, d] = isoDateOrTimestamp.split('-');
    return `${d}/${m}/${y}`;
  }
  const parsed = new Date(isoDateOrTimestamp);
  if (Number.isNaN(parsed.getTime())) return isoDateOrTimestamp;
  return new Intl.DateTimeFormat('pt-BR', { dateStyle: 'short', timeStyle: 'short' }).format(
    parsed,
  );
}

function statusBadgeLabel(status: ExitChecklistItemStatus): string {
  if (status === 'checked') return 'Conferido';
  if (status === 'attention') return 'Atenção';
  return 'Não testado';
}

export function buildWarrantyDocumentHtml(
  mode: 'a4' | 'thermal',
  payload: WarrantyPrintPayload,
): string {
  const paddedNumber = String(payload.orderNumber).padStart(5, '0');
  const money = (cents: number | null) => (cents === null ? 'A definir' : quoteMoney(cents));

  if (mode === 'thermal') {
    const itemRows = payload.items.length
      ? payload.items
          .map(
            (item) => `
          <div class="row">
            <span>${escapeHtml(item.description)} (${item.quantity}x)</span>
            <strong>${escapeHtml(money(item.unit_price_cents * item.quantity))}</strong>
          </div>`,
          )
          .join('')
      : `<div class="row"><span>${escapeHtml(payload.problemDescription)}</span></div>`;

    return `<!doctype html>
<html lang="pt-BR">
<head>
  <meta charset="utf-8" />
  <title>Recibo Térmico OS #${paddedNumber}</title>
  <style>
    @page { size: 80mm auto; margin: 3mm; }
    * { box-sizing: border-box; }
    body {
      width: 72mm;
      margin: 0 auto;
      padding: 2mm 0;
      font-family: 'Courier New', Courier, monospace;
      font-size: 11px;
      line-height: 1.35;
      color: #000;
    }
    h1, h2, p { margin: 0; }
    .center { text-align: center; }
    .divider { border-top: 1px dashed #000; margin: 6px 0; }
    .row { display: flex; justify-content: space-between; gap: 6px; margin: 2px 0; }
    .terms { font-size: 10px; margin-top: 4px; white-space: pre-wrap; }
    .url { font-size: 9px; word-break: break-all; margin-top: 4px; }
  </style>
</head>
<body>
  <div class="center">
    <h1>${escapeHtml(payload.companyName)}</h1>
    <p><strong>COMPROVANTE E GARANTIA</strong></p>
    <p>OS #${paddedNumber}</p>
  </div>
  <div class="divider"></div>
  <p><strong>Cliente:</strong> ${escapeHtml(payload.clientName || 'Não informado')}</p>
  ${payload.deviceModel ? `<p><strong>Aparelho:</strong> ${escapeHtml(payload.deviceModel)}</p>` : ''}
  <p><strong>Abertura:</strong> ${escapeHtml(formatDateBr(payload.createdAt))}</p>
  ${payload.pickedUpAt ? `<p><strong>Retirada:</strong> ${escapeHtml(formatDateBr(payload.pickedUpAt))}</p>` : ''}
  <div class="divider"></div>
  <p><strong>Itens / Serviços</strong></p>
  ${itemRows}
  <div class="divider"></div>
  ${payload.subtotalCents !== null && payload.discountCents > 0 ? `<div class="row"><span>Subtotal</span><span>${escapeHtml(money(payload.subtotalCents))}</span></div><div class="row"><span>Desconto</span><span>-${escapeHtml(money(payload.discountCents))}</span></div>` : ''}
  <div class="row"><span><strong>Total</strong></span><strong>${escapeHtml(money(payload.totalCents))}</strong></div>
  <div class="row"><span>Recebido</span><span>${escapeHtml(money(payload.receivedCents))}</span></div>
  ${payload.giftDescription ? `<p><strong>Brinde:</strong> ${escapeHtml(payload.giftDescription)}</p>` : ''}
  <div class="divider"></div>
  <p><strong>Garantia:</strong> ${escapeHtml(formatDateBr(payload.warrantyStartsOn))} até ${escapeHtml(formatDateBr(payload.warrantyEndsOn))}</p>
  <p class="terms">${escapeHtml(payload.warrantyCoverage)}</p>
  ${payload.warrantyUrl ? `<p class="url">Consulta online: ${escapeHtml(payload.warrantyUrl)}</p>` : ''}
  <div class="divider"></div>
  <p class="center">Obrigado pela preferência!</p>
</body>
</html>`;
  }

  const itemsTable = payload.items.length
    ? `<table>
        <thead><tr><th>Descrição</th><th>Qtd.</th><th class="num">Total</th></tr></thead>
        <tbody>
          ${payload.items
            .map(
              (item) => `<tr>
                <td>${escapeHtml(item.description)}</td>
                <td>${item.quantity}</td>
                <td class="num">${escapeHtml(money(item.unit_price_cents * item.quantity))}</td>
              </tr>`,
            )
            .join('')}
        </tbody>
      </table>`
    : `<p>${escapeHtml(payload.problemDescription)}</p>`;

  const checklistSection = payload.checklistItems.length
    ? `<section class="box">
        <h2>Checklist de saída (${escapeHtml(payload.checklistCategory)})</h2>
        <table>
          <thead><tr><th>Item conferido</th><th>Situação</th><th>Observação</th></tr></thead>
          <tbody>
            ${payload.checklistItems
              .map(
                (item) => `<tr>
                  <td>${escapeHtml(item.label)}</td>
                  <td><span class="badge ${item.status}">${escapeHtml(statusBadgeLabel(item.status))}</span></td>
                  <td>${escapeHtml(item.notes || '—')}</td>
                </tr>`,
              )
              .join('')}
          </tbody>
        </table>
      </section>`
    : '';

  const photosSection = payload.photoUrls.length
    ? `<section class="box">
        <h2>Registros fotográficos</h2>
        <div class="photos">
          ${payload.photoUrls
            .map(
              (photo) => `<figure>
                <img src="${escapeHtml(photo.url)}" alt="${escapeHtml(photo.label)}" />
                <figcaption>${escapeHtml(photo.label)}</figcaption>
              </figure>`,
            )
            .join('')}
        </div>
      </section>`
    : '';

  const safeSignature =
    payload.customerSignatureSvg && payload.customerSignatureSvg.startsWith('data:image/svg+xml;base64,')
      ? `<img class="sig-img" src="${escapeHtml(payload.customerSignatureSvg)}" alt="Assinatura do cliente" />`
      : '<div class="sig-line"></div>';

  return `<!doctype html>
<html lang="pt-BR">
<head>
  <meta charset="utf-8" />
  <title>Termo de Garantia OS #${paddedNumber}</title>
  <style>
    @page { size: A4; margin: 12mm; }
    * { box-sizing: border-box; }
    body {
      font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif;
      font-size: 12px;
      line-height: 1.45;
      color: #111827;
      margin: 0;
    }
    header {
      display: flex;
      justify-content: space-between;
      align-items: flex-start;
      padding-bottom: 10px;
      border-bottom: 2px solid #111827;
      margin-bottom: 12px;
    }
    h1 { font-size: 18px; margin: 0 0 2px; }
    h2 { font-size: 13px; text-transform: uppercase; letter-spacing: 0.04em; margin: 0 0 8px; color: #374151; }
    p { margin: 2px 0; }
    .grid { display: grid; grid-template-columns: 1fr 1fr; gap: 10px; margin-bottom: 10px; }
    .box { border: 1px solid #d1d5db; border-radius: 8px; padding: 10px 12px; margin-bottom: 10px; break-inside: avoid; }
    table { width: 100%; border-collapse: collapse; font-size: 11.5px; }
    th, td { text-align: left; padding: 5px 6px; border-bottom: 1px solid #e5e7eb; }
    .num { text-align: right; }
    .totals { display: grid; gap: 3px; margin-top: 8px; justify-content: end; text-align: right; }
    .badge { display: inline-block; padding: 2px 7px; border-radius: 999px; font-size: 10px; font-weight: 700; }
    .badge.checked { background: #dcfce7; color: #166534; }
    .badge.attention { background: #fee2e2; color: #991b1b; }
    .badge.untested { background: #f3f4f6; color: #374151; }
    .photos { display: grid; grid-template-columns: repeat(3, 1fr); gap: 8px; }
    figure { margin: 0; border: 1px solid #e5e7eb; border-radius: 6px; padding: 4px; text-align: center; }
    figure img { width: 100%; max-height: 140px; object-fit: cover; border-radius: 4px; }
    figcaption { font-size: 10px; color: #4b5563; margin-top: 3px; }
    .signatures { display: grid; grid-template-columns: 1fr 1fr; gap: 24px; margin-top: 18px; break-inside: avoid; }
    .sig-box { text-align: center; }
    .sig-line { height: 48px; border-bottom: 1px solid #374151; margin-bottom: 4px; }
    .sig-img { max-height: 52px; max-width: 220px; display: block; margin: 0 auto 4px; border-bottom: 1px solid #374151; }
  </style>
</head>
<body>
  <header>
    <div>
      <h1>${escapeHtml(payload.companyName)}</h1>
      <p>Termo de Garantia e Comprovante de Entrega</p>
    </div>
    <div style="text-align:right">
      <p><strong>OS #${paddedNumber}</strong></p>
      <p>Entrada: ${escapeHtml(formatDateBr(payload.createdAt))}</p>
      ${payload.pickedUpAt ? `<p>Retirada: ${escapeHtml(formatDateBr(payload.pickedUpAt))}</p>` : ''}
    </div>
  </header>

  <div class="grid">
    <section class="box" style="margin:0">
      <h2>Cliente</h2>
      <p><strong>${escapeHtml(payload.clientName || 'Não informado')}</strong></p>
      ${payload.clientDocument ? `<p>Documento: ${escapeHtml(payload.clientDocument)}</p>` : ''}
      ${payload.clientPhone ? `<p>Telefone: ${escapeHtml(payload.clientPhone)}</p>` : ''}
    </section>
    <section class="box" style="margin:0">
      <h2>Aparelho</h2>
      <p><strong>${escapeHtml(payload.deviceModel || 'Não informado')}</strong></p>
      <p>Relato: ${escapeHtml(payload.problemDescription)}</p>
      ${payload.finalReport ? `<p>Laudo: ${escapeHtml(payload.finalReport)}</p>` : ''}
    </section>
  </div>

  <section class="box">
    <h2>Serviços, peças e financeiro</h2>
    ${itemsTable}
    <div class="totals">
      ${payload.subtotalCents !== null && payload.discountCents > 0 ? `<p>Subtotal: ${escapeHtml(money(payload.subtotalCents))} · Desconto: -${escapeHtml(money(payload.discountCents))}</p>` : ''}
      <p><strong>Valor Total: ${escapeHtml(money(payload.totalCents))}</strong> · Recebido: <strong>${escapeHtml(money(payload.receivedCents))}</strong></p>
      ${payload.giftDescription ? `<p>Brinde entregue: ${escapeHtml(payload.giftDescription)}</p>` : ''}
    </div>
  </section>

  <section class="box">
    <h2>Termos de Garantia</h2>
    <p><strong>Vigência:</strong> ${escapeHtml(formatDateBr(payload.warrantyStartsOn))} até ${escapeHtml(formatDateBr(payload.warrantyEndsOn))}</p>
    <p>${escapeHtml(payload.warrantyCoverage)}</p>
    ${payload.warrantyUrl ? `<p style="font-size:10.5px;color:#4b5563">Link público de garantia: ${escapeHtml(payload.warrantyUrl)}</p>` : ''}
  </section>

  ${checklistSection}
  ${photosSection}

  <div class="signatures">
    <div class="sig-box">
      <div class="sig-line"></div>
      <p><strong>${escapeHtml(payload.responsibleName || payload.companyName)}</strong></p>
      <p>Responsável técnico / atendimento</p>
    </div>
    <div class="sig-box">
      ${safeSignature}
      <p><strong>${escapeHtml(payload.clientName || 'Cliente')}</strong></p>
      <p>Assinatura do cliente na retirada</p>
    </div>
  </div>
</body>
</html>`;
}
