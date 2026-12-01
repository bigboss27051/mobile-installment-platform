export type CreateRichMenuInput = {
  accessToken: string;
  body: unknown;
};

export type UploadRichMenuImageInput = {
  accessToken: string;
  richMenuId: string;
  image: Buffer;
  contentType: string;
};

export type RichMenuIdInput = {
  accessToken: string;
  richMenuId: string;
};

export interface LineRichMenuPort {
  createRichMenu(input: CreateRichMenuInput): Promise<{ richMenuId: string }>;
  uploadRichMenuImage(input: UploadRichMenuImageInput): Promise<void>;
  setDefaultRichMenu(input: RichMenuIdInput): Promise<void>;
  deleteRichMenu(input: RichMenuIdInput): Promise<void>;
}

export const LINE_RICH_MENU = Symbol('LINE_RICH_MENU');
