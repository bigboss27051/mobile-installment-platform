const AGENT_PATTERN = /^SA(\d+)$/;
const WITHDRAW_PATTERN = /^SW(\d+)$/;
const INVITE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

function nextPadded(
  current: string | null | undefined,
  pattern: RegExp,
  prefix: string,
): string {
  const match = current?.match(pattern);
  const parsed = match ? Number(match[1]) : 0;
  const next = Number.isSafeInteger(parsed) && parsed >= 0 ? parsed + 1 : 1;
  return `${prefix}${String(next).padStart(6, '0')}`;
}

export function nextAgentNumber(current: string | null | undefined): string {
  return nextPadded(current, AGENT_PATTERN, 'SA');
}

export function nextWithdrawNumber(current: string | null | undefined): string {
  return nextPadded(current, WITHDRAW_PATTERN, 'SW');
}

export function generateInviteCode(
  randomPart: () => string = () =>
    Array.from(
      { length: 6 },
      () => INVITE_ALPHABET[Math.floor(Math.random() * INVITE_ALPHABET.length)],
    ).join(''),
): string {
  return `SALE-${randomPart()}`;
}
