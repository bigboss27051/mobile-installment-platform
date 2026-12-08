import { HttpLineRichMenuAdapter } from './http-line-rich-menu.adapter';

describe('HttpLineRichMenuAdapter', () => {
  it('createRichMenu posts JSON and returns richMenuId', async () => {
    const fetchImpl = jest.fn().mockResolvedValue({
      ok: true,
      json: async () => ({ richMenuId: 'richmenu-abc' }),
      text: async () => '',
    });
    const adapter = new HttpLineRichMenuAdapter(
      fetchImpl as unknown as typeof fetch,
    );
    const result = await adapter.createRichMenu({
      accessToken: 'tok',
      body: { name: 'mip' },
    });
    expect(result.richMenuId).toBe('richmenu-abc');
    expect(fetchImpl).toHaveBeenCalledWith(
      'https://api.line.me/v2/bot/richmenu',
      expect.objectContaining({
        method: 'POST',
        headers: expect.objectContaining({
          Authorization: 'Bearer tok',
          'Content-Type': 'application/json',
        }),
      }),
    );
  });

  it('uploadRichMenuImage posts binary to api-data', async () => {
    const fetchImpl = jest.fn().mockResolvedValue({
      ok: true,
      text: async () => '',
    });
    const adapter = new HttpLineRichMenuAdapter(
      fetchImpl as unknown as typeof fetch,
    );
    const image = Buffer.from([1, 2, 3]);
    await adapter.uploadRichMenuImage({
      accessToken: 'tok',
      richMenuId: 'richmenu-abc',
      image,
      contentType: 'image/png',
    });
    expect(fetchImpl).toHaveBeenCalledWith(
      'https://api-data.line.me/v2/bot/richmenu/richmenu-abc/content',
      expect.objectContaining({
        method: 'POST',
        headers: expect.objectContaining({
          Authorization: 'Bearer tok',
          'Content-Type': 'image/png',
        }),
        body: expect.any(Uint8Array),
      }),
    );
    const uploaded = fetchImpl.mock.calls[0][1].body as Uint8Array;
    expect(Buffer.from(uploaded)).toEqual(image);
  });

  it('setDefaultRichMenu and deleteRichMenu call LINE paths', async () => {
    const fetchImpl = jest.fn().mockResolvedValue({
      ok: true,
      text: async () => '',
    });
    const adapter = new HttpLineRichMenuAdapter(
      fetchImpl as unknown as typeof fetch,
    );
    await adapter.setDefaultRichMenu({
      accessToken: 'tok',
      richMenuId: 'richmenu-abc',
    });
    await adapter.deleteRichMenu({
      accessToken: 'tok',
      richMenuId: 'richmenu-old',
    });
    expect(fetchImpl).toHaveBeenNthCalledWith(
      1,
      'https://api.line.me/v2/bot/user/all/richmenu/richmenu-abc',
      expect.objectContaining({ method: 'POST' }),
    );
    expect(fetchImpl).toHaveBeenNthCalledWith(
      2,
      'https://api.line.me/v2/bot/richmenu/richmenu-old',
      expect.objectContaining({ method: 'DELETE' }),
    );
  });
});
