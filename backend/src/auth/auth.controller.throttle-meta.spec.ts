import 'reflect-metadata';
import { AuthController } from './auth.controller';

describe('AuthController throttle metadata', () => {
  it('throttles register-owner like login (5 / 60s)', () => {
    const registerOwner = AuthController.prototype.registerOwner;
    const login = AuthController.prototype.login;

    expect(Reflect.getMetadata('THROTTLER:LIMITdefault', registerOwner)).toBe(
      5,
    );
    expect(Reflect.getMetadata('THROTTLER:TTLdefault', registerOwner)).toBe(
      60_000,
    );
    expect(Reflect.getMetadata('THROTTLER:LIMITdefault', login)).toBe(5);
    expect(Reflect.getMetadata('THROTTLER:TTLdefault', login)).toBe(60_000);
  });
});
