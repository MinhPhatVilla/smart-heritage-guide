import { describe, expect, it, vi } from 'vitest';
import { HERITAGE_SITES } from '../data/heritageSites';
import { answerLocal } from './localHeritageChat';

const palace = HERITAGE_SITES.find(s => s.id === 'dinh-doc-lap')!;
const market = HERITAGE_SITES.find(s => s.id === 'cho-ben-thanh')!;
const question = 'Dinh Độc Lập có lịch sử như thế nào?';

describe('DiGo offline guide', () => {
  it('resolves each full catalog title to its own ticket record', async () => {
    const errors = [];
    for (const site of HERITAGE_SITES) {
      const reply = await answerLocal('Giá vé ' + site.translations.vi.name + '?', HERITAGE_SITES);
      if (reply.citations[0]?.site_id !== site.id) errors.push(site.id);
    }
    expect(errors).toEqual([]);
  });

  it('reads live catalog fields without generating numbers', async () => {
    const generate = vi.fn();
    const reply = await answerLocal('Gia ve va gio mo cua Dinh Doc Lap?', [
      { ...palace, ticketPrice: '123đ' },
    ], undefined, generate);
    expect(reply.answer).toContain('123đ');
    expect(reply.answer).toContain(palace.translations.vi.openingHours);
    expect(generate).not.toHaveBeenCalled();
  });

  it('uses context for a follow-up and honors an explicit change of site', async () => {
    const hours = await answerLocal('Mở cửa mấy giờ?', HERITAGE_SITES, palace.id);
    expect(hours.answer).toContain(palace.translations.vi.openingHours);
    const food = await answerLocal('Quanh Chợ Bến Thành có quán ăn nào?', HERITAGE_SITES, palace.id);
    expect(food.citations[0].site_id).toBe(market.id);
    expect(food.citations[0].source_type).toBe('restaurant');
  });

  it('uses a short prompt for the chosen site and returns a clickable source', async () => {
    const generate = vi.fn(async (_prompt: string) => palace.translations.vi.shortSummary);
    const result = await answerLocal(question, HERITAGE_SITES, undefined, generate);
    expect(result.mode).toBe('gemma');
    expect(result.citations[0].site_id).toBe(palace.id);
    expect(generate.mock.calls[0][0]).toContain(palace.translations.vi.shortSummary);
    expect(generate.mock.calls[0][0]).not.toContain(market.translations.vi.shortSummary);
    expect(generate.mock.calls[0][0].length).toBeLessThan(2600);
  });

  it('falls back to a sourced passage on error or unsupported numbers', async () => {
    for (const generate of [
      async () => { throw new Error('engine unavailable'); },
      async () => palace.translations.vi.shortSummary + ' 987654321',
      async () => '',
    ]) {
      const reply = await answerLocal(question, HERITAGE_SITES, undefined, generate);
      expect(reply.mode).toBe('catalog');
      expect(reply.answer).toContain(palace.translations.vi.shortSummary);
      expect(reply.answer).not.toContain('987654321');
    }
  });

  it.each(['12 nhân 8 bằng bao nhiêu?', 'Dinh Độc Lập viết code Python', 'Tại sao bầu trời màu xanh?'])(
    'rejects an unrelated question even on a selected pin: %s', async question => {
      const generate = vi.fn();
      const reply = await answerLocal(question, HERITAGE_SITES, palace.id, generate);
      expect(reply.citations).toEqual([]);
      expect(reply.answer).toContain('chỉ hỗ trợ');
      expect(generate).not.toHaveBeenCalled();
    }
  );

  it('looks up a person without a landmark name', async () => {
    const reply = await answerLocal('Ngo Viet Thu la ai?', HERITAGE_SITES);
    expect(reply.answer).toContain('Ngô Viết Thụ');
    expect(reply.citations[0].site_id).toBe(palace.id);
  });

  it('asks for a landmark when there is no match', async () => {
    const generate = vi.fn();
    const reply = await answerLocal('Lịch sử nơi này?', HERITAGE_SITES, undefined, generate);
    expect(reply.citations).toEqual([]);
    expect(generate).not.toHaveBeenCalled();
  });
});
