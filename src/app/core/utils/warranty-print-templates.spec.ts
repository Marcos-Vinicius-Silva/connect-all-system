import { describe, expect, it } from 'vitest';
import {
  buildWarrantyDocumentHtml,
  countExitChecklist,
  defaultExitChecklistItems,
  defaultWarrantyCoverage,
  defaultWarrantyWindow,
  mergeExitChecklistItems,
} from './warranty-print-templates';

describe('warranty-print-templates', () => {
  it('monta os 7 itens padrão da categoria Celular e preserva itens customizados e salvos', () => {
    expect(defaultExitChecklistItems('Celular')).toHaveLength(7);

    const merged = mergeExitChecklistItems(
      'Celular',
      [{ label: 'Cliente conferiu alto-falante externo' }],
      [{ label: 'Estado visual, lacres e garantia', status: 'attention', notes: 'Trinco leve na tampa' }],
    );

    expect(merged).toHaveLength(8);
    expect(merged[0]).toEqual({
      label: 'Estado visual, lacres e garantia',
      status: 'attention',
      notes: 'Trinco leve na tampa',
    });
    expect(merged[7].label).toBe('Cliente conferiu alto-falante externo');
    expect(countExitChecklist(merged)).toEqual({ checked: 7, attention: 1, untested: 0 });
  });

  it('calcula janela padrão de 90 dias e gera HTML A4 e térmico escapando caracteres', () => {
    const window90 = defaultWarrantyWindow('2026-12-18', 90);
    expect(window90).toEqual({ startsOn: '2026-12-18', endsOn: '2027-03-18' });

    const coverage = defaultWarrantyCoverage([{ description: 'Troca de tela' }], 'Tela quebrada');
    expect(coverage).toContain('Troca de tela');

    const payload = {
      companyName: 'Connect Paulista',
      orderNumber: 137,
      createdAt: '2026-12-17T10:00:00Z',
      pickedUpAt: '2026-12-18T12:00:00Z',
      clientName: 'Joseilton <Silva>',
      clientPhone: '11999999999',
      clientDocument: null,
      deviceModel: 'Samsung A21s',
      problemDescription: 'Troca de frontal',
      finalReport: 'Substituição concluída',
      items: [{ description: 'Troca de tela', quantity: 1, unit_price_cents: 15000 }],
      subtotalCents: 15000,
      discountCents: 0,
      totalCents: 15000,
      receivedCents: 15000,
      giftDescription: 'Película 3D',
      responsibleName: 'Fernanda',
      warrantyStartsOn: window90.startsOn,
      warrantyEndsOn: window90.endsOn,
      warrantyCoverage: coverage,
      warrantyUrl: 'https://connect-all-system.vercel.app/garantia#123',
      checklistCategory: 'Celular',
      checklistItems: [{ label: 'Estado visual, lacres e garantia', status: 'checked' as const, notes: null }],
      customerSignatureSvg: null,
      photoUrls: [],
    };

    const a4 = buildWarrantyDocumentHtml('a4', payload);
    expect(a4).toContain('OS #00137');
    expect(a4).toContain('Joseilton &lt;Silva&gt;');
    expect(a4).toContain('Checklist de saída (Celular)');

    const thermal = buildWarrantyDocumentHtml('thermal', payload);
    expect(thermal).toContain('size: 80mm auto');
    expect(thermal).toContain('OS #00137');
    expect(thermal).toContain('Película 3D');
  });
});
