import { useEffect, useState } from 'react';
import Alert from '@mui/material/Alert';
import Box from '@mui/material/Box';
import Button from '@mui/material/Button';
import Stack from '@mui/material/Stack';
import Typography from '@mui/material/Typography';
import { ApiError, resolveApiRequestUrl } from './api';
import { MIP_STACK, MIP_TOKENS } from './ui/theme';

type PayContract = {
  contractId: string;
  contractNumber: string;
  statusLabel: string;
  nextDueAmount: string | null;
  nextDueDate: string | null;
  outstandingBalance: string;
  currency: string;
};

type SessionView = {
  merchantName: string;
  consumed: boolean;
  contracts: PayContract[];
};

type IntentView = {
  id: string;
  status: string;
  amount?: string;
  qrPayload: unknown;
};

type AmountChoice = 'NEXT' | 'OUTSTANDING';

function apiUrl(path: string): string {
  return resolveApiRequestUrl(
    path,
    import.meta.env.VITE_API_ORIGIN as string | undefined,
  );
}

async function publicJson<T>(
  path: string,
  init: RequestInit = {},
): Promise<T> {
  const headers = new Headers(init.headers);
  headers.set('Content-Type', 'application/json');
  const response = await fetch(apiUrl(path), { ...init, headers });
  const body = (await response.json().catch(() => ({}))) as {
    data?: T;
    error?: { message?: string };
  };
  if (!response.ok) {
    throw new ApiError(
      body.error?.message ?? `Request failed (${response.status})`,
      response.status,
    );
  }
  if (Object.prototype.hasOwnProperty.call(body, 'data')) {
    return body.data as T;
  }
  return body as T;
}

function qrImageUrl(payload: unknown): string | null {
  if (
    payload &&
    typeof payload === 'object' &&
    'imageUrlPng' in payload &&
    typeof (payload as { imageUrlPng?: unknown }).imageUrlPng === 'string'
  ) {
    return (payload as { imageUrlPng: string }).imageUrlPng;
  }
  return null;
}

function qrInstructionsUrl(payload: unknown): string | null {
  if (
    payload &&
    typeof payload === 'object' &&
    'hostedInstructionsUrl' in payload &&
    typeof (payload as { hostedInstructionsUrl?: unknown }).hostedInstructionsUrl ===
      'string'
  ) {
    return (payload as { hostedInstructionsUrl: string }).hostedInstructionsUrl;
  }
  return null;
}

export function LinePayPage({ sessionToken }: { sessionToken: string | null }) {
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [session, setSession] = useState<SessionView | null>(null);
  const [intent, setIntent] = useState<IntentView | null>(null);
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    let cancelled = false;
    async function load() {
      if (!sessionToken?.trim()) {
        setError('ลิงก์ไม่ถูกต้อง');
        setLoading(false);
        return;
      }
      try {
        const data = await publicJson<SessionView>(
          `/api/v1/line/pay-sessions/${encodeURIComponent(sessionToken)}`,
        );
        if (!cancelled) {
          setSession(data);
          setError(null);
        }
      } catch (err) {
        if (!cancelled) {
          const status = err instanceof ApiError ? err.status : 0;
          setError(
            status === 410
              ? 'ลิงก์หมดอายุแล้ว ขอใหม่ด้วยคำสั่ง PAY ใน LINE'
              : err instanceof Error
                ? err.message
                : 'โหลดไม่สำเร็จ',
          );
        }
      } finally {
        if (!cancelled) setLoading(false);
      }
    }
    void load();
    return () => {
      cancelled = true;
    };
  }, [sessionToken]);

  async function pay(choice: AmountChoice) {
    if (!sessionToken || !session?.contracts[0]) return;
    const contract = session.contracts[0];
    setSubmitting(true);
    setError(null);
    try {
      const created = await publicJson<IntentView>(
        `/api/v1/line/pay-sessions/${encodeURIComponent(sessionToken)}/payment-intents`,
        {
          method: 'POST',
          headers: {
            'Idempotency-Key': `${sessionToken}:${choice}:${Date.now()}`,
          },
          body: JSON.stringify({
            contractId: contract.contractId,
            amountChoice: choice,
          }),
        },
      );
      setIntent(created);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'สร้างรายการจ่ายไม่สำเร็จ');
    } finally {
      setSubmitting(false);
    }
  }

  const contract = session?.contracts[0];
  const image = intent ? qrImageUrl(intent.qrPayload) : null;
  const instructions = intent ? qrInstructionsUrl(intent.qrPayload) : null;

  return (
    <Box
      sx={{
        minHeight: '100vh',
        bgcolor: MIP_TOKENS.bg,
        color: MIP_TOKENS.text,
        fontFamily: MIP_TOKENS.fontFamily,
        px: 2,
        py: 3,
      }}
    >
      <Box sx={{ maxWidth: MIP_TOKENS.formMax, mx: 'auto' }}>
        <Stack spacing={MIP_STACK.section}>
          <Typography variant="h5" component="h1">
            จ่ายค่างวด
          </Typography>
          {session?.merchantName ? (
            <Typography color="text.secondary">{session.merchantName}</Typography>
          ) : null}

          {loading ? <Typography>กำลังโหลด…</Typography> : null}
          {error ? <Alert severity="error">{error}</Alert> : null}

          {!loading && !error && contract && !intent ? (
            <Stack spacing={MIP_STACK.form}>
              <Typography>
                สัญญา <strong>{contract.contractNumber}</strong> · {contract.statusLabel}
              </Typography>
              <Typography variant="body2" color="text.secondary">
                เลือกยอดชำระ
              </Typography>
              <Stack spacing={MIP_STACK.actions}>
                <Button
                  variant="contained"
                  disabled={submitting || !contract.nextDueAmount}
                  onClick={() => void pay('NEXT')}
                >
                  งวดถัดไป · ฿{contract.nextDueAmount ?? '—'}
                </Button>
                <Button
                  variant="outlined"
                  disabled={
                    submitting ||
                    !contract.outstandingBalance ||
                    contract.outstandingBalance === '0.00'
                  }
                  onClick={() => void pay('OUTSTANDING')}
                >
                  ทั้งยอดค้าง · ฿{contract.outstandingBalance}
                </Button>
              </Stack>
            </Stack>
          ) : null}

          {intent ? (
            <Stack spacing={MIP_STACK.form} sx={{ alignItems: 'center' }}>
              <Typography>
                รอชำระ
                {intent.amount ? ` ฿${intent.amount}` : ''} · สถานะ {intent.status}
              </Typography>
              {image ? (
                <Box
                  component="img"
                  src={image}
                  alt="PromptPay QR"
                  sx={{ width: 220, height: 220 }}
                />
              ) : null}
              {instructions ? (
                <Typography
                  component="a"
                  href={instructions}
                  target="_blank"
                  rel="noreferrer"
                >
                  {instructions}
                </Typography>
              ) : null}
              {!image && !instructions ? (
                <Typography variant="body2" color="text.secondary">
                  {typeof intent.qrPayload === 'string'
                    ? intent.qrPayload
                    : JSON.stringify(intent.qrPayload)}
                </Typography>
              ) : null}
              <Alert severity="info">
                ยังไม่ถือว่าจ่ายจนกว่าผู้ให้บริการยืนยัน
              </Alert>
            </Stack>
          ) : null}
        </Stack>
      </Box>
    </Box>
  );
}
