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

type AwaitingIntent = {
  intentId: string;
  contractNumber: string;
  amount: string;
  currency: string;
  expiresAt: string;
  statusLabel: string;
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
  if (!(init.body instanceof FormData)) {
    headers.set('Content-Type', 'application/json');
  }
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

function slipErrorMessage(err: unknown): string {
  const msg = err instanceof Error ? err.message : 'อัปโหลดสลิปไม่สำเร็จ';
  if (msg.includes('INTENT_EXPIRED')) return 'รายการหมดอายุแล้ว สร้าง QR ใหม่';
  if (msg.includes('INTENT_NOT_AWAITING')) return 'รายการนี้รับชำระแล้วหรือยังไม่พร้อม';
  return msg;
}

export function LinePayPage({
  sessionToken,
  mode = 'pay',
}: {
  sessionToken: string | null;
  mode?: 'pay' | 'slip';
}) {
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [session, setSession] = useState<SessionView | null>(null);
  const [intent, setIntent] = useState<IntentView | null>(null);
  const [awaiting, setAwaiting] = useState<AwaitingIntent[]>([]);
  const [submitting, setSubmitting] = useState(false);
  const [slipSuccess, setSlipSuccess] = useState<string | null>(null);
  const [selectedAwaitingId, setSelectedAwaitingId] = useState<string | null>(
    null,
  );
  const [slipFile, setSlipFile] = useState<File | null>(null);

  useEffect(() => {
    let cancelled = false;
    async function load() {
      if (!sessionToken?.trim()) {
        setError('ลิงก์ไม่ถูกต้อง');
        setLoading(false);
        return;
      }
      try {
        if (mode === 'slip') {
          const data = await publicJson<{ intents: AwaitingIntent[] }>(
            `/api/v1/line/pay-sessions/${encodeURIComponent(sessionToken)}/awaiting-intents`,
          );
          if (!cancelled) {
            setAwaiting(data.intents);
            setSelectedAwaitingId(data.intents[0]?.intentId ?? null);
            setError(null);
          }
        } else {
          const data = await publicJson<SessionView>(
            `/api/v1/line/pay-sessions/${encodeURIComponent(sessionToken)}`,
          );
          if (!cancelled) {
            setSession(data);
            setError(null);
          }
        }
      } catch (err) {
        if (!cancelled) {
          const status = err instanceof ApiError ? err.status : 0;
          setError(
            status === 410
              ? 'ลิงก์หมดอายุแล้ว ขอใหม่ด้วยคำสั่ง PAY หรือ สลิป ใน LINE'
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
  }, [sessionToken, mode]);

  // Poll Stripe status after LINE creates a QR — settles without merchant opening PromptPay.
  useEffect(() => {
    if (
      !sessionToken ||
      !intent?.id ||
      intent.status !== 'AWAITING_PROVIDER'
    ) {
      return;
    }
    const intentId = intent.id;
    let cancelled = false;

    async function tick() {
      try {
        const latest = await publicJson<{
          id: string;
          status: string;
          amount?: string;
        }>(
          `/api/v1/line/pay-sessions/${encodeURIComponent(sessionToken!)}/payment-intents/${encodeURIComponent(intentId)}`,
        );
        if (cancelled) return;
        if (latest.status === 'SUCCEEDED') {
          setIntent((prev) =>
            prev ? { ...prev, status: 'SUCCEEDED', amount: latest.amount } : prev,
          );
          setSlipSuccess(
            latest.amount ? `รับชำระแล้ว ฿${latest.amount}` : 'รับชำระแล้ว',
          );
          return;
        }
        if (latest.status === 'FAILED') {
          setIntent((prev) =>
            prev ? { ...prev, status: 'FAILED' } : prev,
          );
          setError('รายการชำระหมดอายุหรือไม่สำเร็จ สร้างใหม่จากเมนูจ่าย');
        }
      } catch {
        // keep polling
      }
    }

    void tick();
    const timer = window.setInterval(() => {
      void tick();
    }, 3000);
    return () => {
      cancelled = true;
      window.clearInterval(timer);
    };
  }, [sessionToken, intent?.id, intent?.status]);

  async function pay(choice: AmountChoice) {
    if (!sessionToken || !session?.contracts[0]) return;
    const contract = session.contracts[0];
    setSubmitting(true);
    setError(null);
    setSlipSuccess(null);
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

  async function uploadSlip(intentId: string, file: File) {
    if (!sessionToken) return;
    setSubmitting(true);
    setError(null);
    setSlipSuccess(null);
    try {
      const body = new FormData();
      body.append('file', file);
      const result = await publicJson<{ amount?: string }>(
        `/api/v1/line/pay-sessions/${encodeURIComponent(sessionToken)}/payment-intents/${encodeURIComponent(intentId)}/slip`,
        { method: 'POST', body },
      );
      setSlipSuccess(
        result.amount ? `รับชำระแล้ว ฿${result.amount}` : 'รับชำระแล้ว',
      );
      setSlipFile(null);
      if (mode === 'slip') {
        setAwaiting((prev) => prev.filter((row) => row.intentId !== intentId));
        setSelectedAwaitingId(null);
      } else {
        setIntent((prev) =>
          prev ? { ...prev, status: 'SUCCEEDED' } : prev,
        );
      }
    } catch (err) {
      setError(slipErrorMessage(err));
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
            {mode === 'slip' ? 'อัปโหลดสลิป' : 'จ่ายค่างวด'}
          </Typography>
          {session?.merchantName ? (
            <Typography color="text.secondary">{session.merchantName}</Typography>
          ) : null}

          {loading ? <Typography>กำลังโหลด…</Typography> : null}
          {error ? <Alert severity="error">{error}</Alert> : null}
          {slipSuccess ? <Alert severity="success">{slipSuccess}</Alert> : null}

          {mode === 'slip' && !loading && !error ? (
            <Stack spacing={MIP_STACK.form}>
              {awaiting.length === 0 ? (
                <Alert severity="info">ไม่มีรายการรอชำระในขณะนี้</Alert>
              ) : (
                awaiting.map((row) => (
                  <Button
                    key={row.intentId}
                    variant={
                      selectedAwaitingId === row.intentId
                        ? 'contained'
                        : 'outlined'
                    }
                    onClick={() => setSelectedAwaitingId(row.intentId)}
                  >
                    สัญญา {row.contractNumber} · ฿{row.amount} ·{' '}
                    {row.statusLabel}
                  </Button>
                ))
              )}
              {selectedAwaitingId ? (
                <Stack spacing={MIP_STACK.actions}>
                  <input
                    type="file"
                    accept="image/jpeg,image/png,image/webp"
                    aria-label="เลือกไฟล์สลิป"
                    onChange={(e) =>
                      setSlipFile(e.target.files?.[0] ?? null)
                    }
                  />
                  <Button
                    variant="contained"
                    disabled={submitting || !slipFile}
                    onClick={() => {
                      if (slipFile && selectedAwaitingId) {
                        void uploadSlip(selectedAwaitingId, slipFile);
                      }
                    }}
                  >
                    ส่งสลิป
                  </Button>
                </Stack>
              ) : null}
            </Stack>
          ) : null}

          {mode === 'pay' && !loading && !error && contract && !intent ? (
            <Stack spacing={MIP_STACK.form}>
              <Typography>
                สัญญา <strong>{contract.contractNumber}</strong> ·{' '}
                {contract.statusLabel}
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

          {mode === 'pay' && intent ? (
            <Stack spacing={MIP_STACK.form} sx={{ alignItems: 'center' }}>
              <Typography>
                รอชำระ
                {intent.amount ? ` ฿${intent.amount}` : ''} · สถานะ{' '}
                {intent.status}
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
              {intent.status === 'AWAITING_PROVIDER' ? (
                <Stack spacing={MIP_STACK.actions} sx={{ width: '100%' }}>
                  <Typography variant="body2">
                    อัปโหลดสลิปหากยังไม่ยืนยัน
                  </Typography>
                  <input
                    type="file"
                    accept="image/jpeg,image/png,image/webp"
                    aria-label="เลือกไฟล์สลิปหลังสร้าง QR"
                    onChange={(e) =>
                      setSlipFile(e.target.files?.[0] ?? null)
                    }
                  />
                  <Button
                    variant="outlined"
                    disabled={submitting || !slipFile}
                    onClick={() => {
                      if (slipFile && intent.id) {
                        void uploadSlip(intent.id, slipFile);
                      }
                    }}
                  >
                    ส่งสลิป
                  </Button>
                </Stack>
              ) : null}
            </Stack>
          ) : null}
        </Stack>
      </Box>
    </Box>
  );
}
