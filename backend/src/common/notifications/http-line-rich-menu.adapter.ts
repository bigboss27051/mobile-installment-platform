import {
  CreateRichMenuInput,
  LineRichMenuPort,
  RichMenuIdInput,
  UploadRichMenuImageInput,
} from './line-rich-menu.port';

const LINE_API = 'https://api.line.me';
const LINE_DATA_API = 'https://api-data.line.me';

type FetchLike = typeof fetch;

/** Not Nest-injectable: construct via factory (fetch is not a DI token). */
export class HttpLineRichMenuAdapter implements LineRichMenuPort {
  constructor(private readonly fetchImpl: FetchLike = fetch) {}

  async createRichMenu(
    input: CreateRichMenuInput,
  ): Promise<{ richMenuId: string }> {
    const response = await this.fetchImpl(`${LINE_API}/v2/bot/richmenu`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${input.accessToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(input.body),
    });
    if (!response.ok) {
      const detail = await response.text().catch(() => '');
      throw new Error(
        `LINE create rich menu failed (${response.status})${detail ? `: ${detail.slice(0, 200)}` : ''}`,
      );
    }
    const payload = (await response.json()) as { richMenuId?: string };
    if (!payload.richMenuId) {
      throw new Error('LINE create rich menu succeeded without richMenuId.');
    }
    return { richMenuId: payload.richMenuId };
  }

  async uploadRichMenuImage(input: UploadRichMenuImageInput): Promise<void> {
    const response = await this.fetchImpl(
      `${LINE_DATA_API}/v2/bot/richmenu/${encodeURIComponent(input.richMenuId)}/content`,
      {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${input.accessToken}`,
          'Content-Type': input.contentType,
        },
        body: new Uint8Array(input.image),
      },
    );
    if (!response.ok) {
      const detail = await response.text().catch(() => '');
      throw new Error(
        `LINE upload rich menu image failed (${response.status})${detail ? `: ${detail.slice(0, 200)}` : ''}`,
      );
    }
  }

  async setDefaultRichMenu(input: RichMenuIdInput): Promise<void> {
    const response = await this.fetchImpl(
      `${LINE_API}/v2/bot/user/all/richmenu/${encodeURIComponent(input.richMenuId)}`,
      {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${input.accessToken}`,
        },
      },
    );
    if (!response.ok) {
      const detail = await response.text().catch(() => '');
      throw new Error(
        `LINE set default rich menu failed (${response.status})${detail ? `: ${detail.slice(0, 200)}` : ''}`,
      );
    }
  }

  async deleteRichMenu(input: RichMenuIdInput): Promise<void> {
    const response = await this.fetchImpl(
      `${LINE_API}/v2/bot/richmenu/${encodeURIComponent(input.richMenuId)}`,
      {
        method: 'DELETE',
        headers: {
          Authorization: `Bearer ${input.accessToken}`,
        },
      },
    );
    if (!response.ok) {
      const detail = await response.text().catch(() => '');
      throw new Error(
        `LINE delete rich menu failed (${response.status})${detail ? `: ${detail.slice(0, 200)}` : ''}`,
      );
    }
  }
}
