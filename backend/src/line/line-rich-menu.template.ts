export const LINE_RICH_MENU_SIZE = { width: 2500, height: 1686 } as const;

/** Message texts must match LineWebhookService command handlers. */
export const FIXED_RICH_MENU_MESSAGES = [
  'ยอด',
  'งวดถัดไป',
  'ประวัติ',
  'จ่าย',
  'สลิป',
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
 * Full-size layout: two rows of three equal cells (2×3).
 * Areas tile the entire 2500×1686 canvas with no gaps/overlap.
 */
export function buildFixedRichMenuBody(): LineRichMenuCreateBody {
  const { width: W, height: H } = LINE_RICH_MENU_SIZE;
  const halfH = Math.floor(H / 2);
  const topH = halfH;
  const bottomH = H - halfH;
  const colW = Math.floor(W / 3);
  const lastW = W - colW * 2;

  const cell = (
    col: 0 | 1 | 2,
    row: 0 | 1,
    text: string,
  ): { bounds: LineRichMenuBounds; text: string } => ({
    bounds: {
      x: col === 2 ? colW * 2 : col * colW,
      y: row === 0 ? 0 : topH,
      width: col === 2 ? lastW : colW,
      height: row === 0 ? topH : bottomH,
    },
    text,
  });

  const cells = [
    cell(0, 0, FIXED_RICH_MENU_MESSAGES[0]),
    cell(1, 0, FIXED_RICH_MENU_MESSAGES[1]),
    cell(2, 0, FIXED_RICH_MENU_MESSAGES[2]),
    cell(0, 1, FIXED_RICH_MENU_MESSAGES[3]),
    cell(1, 1, FIXED_RICH_MENU_MESSAGES[4]),
    cell(2, 1, FIXED_RICH_MENU_MESSAGES[5]),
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
