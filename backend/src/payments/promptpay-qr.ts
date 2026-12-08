const MOBILE_RE = /^0[0-9]{9}$/;
const AMOUNT_RE = /^[0-9]+\.[0-9]{2}$/;

function tlv(id: string, value: string): string {
  const len = value.length.toString().padStart(2, '0');
  return `${id}${len}${value}`;
}

function toPromptPayPhoneTarget(mobile: string): string {
  return `0066${mobile.slice(1)}`;
}

/** CRC-16/CCITT-FALSE over ASCII bytes (EMVCo QR). */
function crc16CcittFalse(input: string): string {
  let crc = 0xffff;
  for (let i = 0; i < input.length; i += 1) {
    crc ^= input.charCodeAt(i) << 8;
    for (let bit = 0; bit < 8; bit += 1) {
      if (crc & 0x8000) {
        crc = ((crc << 1) ^ 0x1021) & 0xffff;
      } else {
        crc = (crc << 1) & 0xffff;
      }
    }
  }
  return crc.toString(16).toUpperCase().padStart(4, '0');
}

/**
 * Build a Thai PromptPay EMVCo QR payload (Tag 29 phone AID) with fixed amount.
 * Does not call any payment provider.
 */
export function buildPromptPayEmvPayload(
  mobile: string,
  amount: string,
): string {
  if (!MOBILE_RE.test(mobile)) {
    throw new Error('Invalid PromptPay mobile.');
  }
  if (!AMOUNT_RE.test(amount)) {
    throw new Error('Invalid amount format.');
  }
  const numeric = Number(amount);
  if (!(numeric > 0)) {
    throw new Error('Amount must be greater than zero.');
  }

  const merchantAccount =
    tlv('00', 'A000000677010111') + tlv('01', toPromptPayPhoneTarget(mobile));

  const body =
    tlv('00', '01') +
    tlv('01', '12') +
    tlv('29', merchantAccount) +
    tlv('53', '764') +
    tlv('54', amount) +
    tlv('58', 'TH') +
    '6304';

  return body + crc16CcittFalse(body);
}
