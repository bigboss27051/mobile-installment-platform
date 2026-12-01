import { SandboxLineRichMenuAdapter } from './sandbox-line-rich-menu.adapter';

describe('SandboxLineRichMenuAdapter', () => {
  const adapter = new SandboxLineRichMenuAdapter();

  it('createRichMenu returns a fake id without HTTP', async () => {
    const id = await adapter.createRichMenu({
      accessToken: 'tok',
      body: { name: 'x' },
    });
    expect(id.richMenuId).toMatch(/^sandbox_richmenu_/);
  });

  it('upload / setDefault / delete resolve', async () => {
    await expect(
      adapter.uploadRichMenuImage({
        accessToken: 'tok',
        richMenuId: 'sandbox_richmenu_1',
        image: Buffer.from('png'),
        contentType: 'image/png',
      }),
    ).resolves.toBeUndefined();
    await expect(
      adapter.setDefaultRichMenu({
        accessToken: 'tok',
        richMenuId: 'sandbox_richmenu_1',
      }),
    ).resolves.toBeUndefined();
    await expect(
      adapter.deleteRichMenu({
        accessToken: 'tok',
        richMenuId: 'sandbox_richmenu_1',
      }),
    ).resolves.toBeUndefined();
  });
});
