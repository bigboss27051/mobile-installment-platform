import {
  LINE_RICH_MENU_SIZE,
  buildFixedRichMenuBody,
  FIXED_RICH_MENU_MESSAGES,
} from './line-rich-menu.template';

describe('line-rich-menu.template', () => {
  it('uses LINE full-size canvas', () => {
    expect(LINE_RICH_MENU_SIZE).toEqual({ width: 2500, height: 1686 });
  });

  it('maps six buttons to webhook command texts', () => {
    expect(FIXED_RICH_MENU_MESSAGES).toEqual([
      'ยอด',
      'งวดถัดไป',
      'ประวัติ',
      'จ่าย',
      'สลิป',
      'ช่วยเหลือ',
    ]);
  });

  it('buildFixedRichMenuBody covers canvas with message actions', () => {
    const body = buildFixedRichMenuBody();
    expect(body.size).toEqual(LINE_RICH_MENU_SIZE);
    expect(body.selected).toBe(true);
    expect(body.name).toBe('mip-fixed-installment');
    expect(body.chatBarText).toBe('เมนู');
    expect(body.areas).toHaveLength(6);

    const texts = body.areas.map((a) => a.action.text);
    expect(texts).toEqual(FIXED_RICH_MENU_MESSAGES);
    for (const area of body.areas) {
      expect(area.action.type).toBe('message');
      expect(area.bounds.width).toBeGreaterThan(0);
      expect(area.bounds.height).toBeGreaterThan(0);
    }

    const covered = body.areas.reduce(
      (sum, a) => sum + a.bounds.width * a.bounds.height,
      0,
    );
    expect(covered).toBe(
      LINE_RICH_MENU_SIZE.width * LINE_RICH_MENU_SIZE.height,
    );
  });
});
