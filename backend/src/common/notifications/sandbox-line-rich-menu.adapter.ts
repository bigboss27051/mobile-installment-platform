import { randomUUID } from 'crypto';
import { Injectable } from '@nestjs/common';
import {
  CreateRichMenuInput,
  LineRichMenuPort,
  RichMenuIdInput,
  UploadRichMenuImageInput,
} from './line-rich-menu.port';

@Injectable()
export class SandboxLineRichMenuAdapter implements LineRichMenuPort {
  async createRichMenu(
    input: CreateRichMenuInput,
  ): Promise<{ richMenuId: string }> {
    void input;
    return { richMenuId: `sandbox_richmenu_${randomUUID()}` };
  }

  async uploadRichMenuImage(input: UploadRichMenuImageInput): Promise<void> {
    void input;
  }

  async setDefaultRichMenu(input: RichMenuIdInput): Promise<void> {
    void input;
  }

  async deleteRichMenu(input: RichMenuIdInput): Promise<void> {
    void input;
  }
}
