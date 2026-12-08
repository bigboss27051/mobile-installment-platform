export const LINE_RICH_MENU_SIZE = { width: 2500, height: 1686 } as const;

/** Message texts must match LineWebhookService command handlers. */
export const FIXED_RICH_MENU_MESSAGES = [
  'ยอด',
  'งวดถัดไป',
  'ประวัติ',
  'จ่าย',
  'ช่วยเหลือ',
] as const;

export type LineRichMenuBounds = {
  x: number;
  y: number;
  width: number;
  height: number;
};

export type LineRichMenuArea = {
  bounds: LineRichMenuBounds;
  action: { type: 'message'; label: string; text: string };
};

export type LineRichMenuCreateBody = {
  size: { width: number; height: number };
  selected: boolean;
  name: string;
  chatBarText: string;
  areas: LineRichMenuArea[];
};

/**
 * Full-size layout: top row 3 equal cells, bottom row 2 equal cells.
 * Areas tile the entire 2500×1686 canvas with no gaps/overlap.
 */
export function buildFixedRichMenuBody(): LineRichMenuCreateBody {
  const { width: W, height: H } = LINE_RICH_MENU_SIZE;
  const halfH = Math.floor(H / 2);
  const topH = halfH;
  const bottomH = H - halfH;
  const topW = Math.floor(W / 3);
  const topLastW = W - topW * 2;
  const bottomW = Math.floor(W / 2);
  const bottomLastW = W - bottomW;

  const cells: Array<{ bounds: LineRichMenuBounds; text: string }> = [
    {
      bounds: { x: 0, y: 0, width: topW, height: topH },
      text: FIXED_RICH_MENU_MESSAGES[0],
    },
    {
      bounds: { x: topW, y: 0, width: topW, height: topH },
      text: FIXED_RICH_MENU_MESSAGES[1],
    },
    {
      bounds: { x: topW * 2, y: 0, width: topLastW, height: topH },
      text: FIXED_RICH_MENU_MESSAGES[2],
    },
    {
      bounds: { x: 0, y: topH, width: bottomW, height: bottomH },
      text: FIXED_RICH_MENU_MESSAGES[3],
    },
    {
      bounds: { x: bottomW, y: topH, width: bottomLastW, height: bottomH },
      text: FIXED_RICH_MENU_MESSAGES[4],
    },
  ];

  return {
    size: { width: W, height: H },
    selected: true,
    name: 'mip-fixed-installment',
    chatBarText: 'เมนู',
    areas: cells.map(({ bounds, text }) => ({
      bounds,
      action: { type: 'message' as const, label: text, text },
    })),
  };
}
