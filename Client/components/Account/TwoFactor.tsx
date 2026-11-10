"use client"
import { useEffect, useState } from 'react';
import QRCode from 'qrcode';
import { twoFactorDisable, twoFactorEnable, twoFactorNewCodes, twoFactorSetup, twoFactorStatus } from '@/app/api/twoFactor';

type Step = 'idle' | 'password' | 'scan' | 'codes' | 'disable' | 'newcodes';

/** Two-step sign-in with an authenticator app: turn on (password, scan, first code, recovery codes), turn off, new recovery codes. */
export default function TwoFactor() {
  const [status, setStatus] = useState<{ enabled: boolean; recoveryCodesLeft: number } | null>(null);
  const [step, setStep] = useState<Step>('idle');
  const [password, setPassword] = useState('');
  const [code, setCode] = useState('');
  const [setup, setSetup] = useState<{ secret: string; otpauth: string; qr: string } | null>(null);
  const [codes, setCodes] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const load = async () => { const r = await twoFactorStatus(); if (r.status === 200) setStatus(r.data); };
  useEffect(() => { void load(); }, []);
  const reset = () => { setStep('idle'); setPassword(''); setCode(''); setSetup(null); setErr(null); };
  const run = async (fn: () => Promise<{ status: number; data?: any; error?: string }>, ok: (data: any) => void | Promise<void>) => {
    setBusy(true); setErr(null);
    const r = await fn();
    if (r.status >= 200 && r.status < 300) await ok(r.data); else setErr(r.error ?? 'That did not work. Please try again.');
    setBusy(false);
  };

  const begin = (e: React.FormEvent) => { e.preventDefault(); void run(() => twoFactorSetup(password), async d => { setSetup({ secret: d.secret, otpauth: d.otpauth, qr: await QRCode.toDataURL(d.otpauth, { margin: 1, width: 192 }) }); setPassword(''); setStep('scan'); }); };
  const finish = (e: React.FormEvent) => { e.preventDefault(); void run(() => twoFactorEnable(code), async d => { setCodes(d.recoveryCodes); setCode(''); setSetup(null); setStep('codes'); await load(); }); };
  const turnOff = (e: React.FormEvent) => { e.preventDefault(); void run(() => twoFactorDisable(password, code), async () => { reset(); await load(); }); };
  const fresh = (e: React.FormEvent) => { e.preventDefault(); void run(() => twoFactorNewCodes(password, code), async d => { setCodes(d.recoveryCodes); setPassword(''); setCode(''); setStep('codes'); await load(); }); };
  const input = 'rounded-md border border-gray-300 px-3 py-2 text-sm w-full';

  if (!status) return null;
  return (
    <section aria-label="Two-step sign-in" className="mt-6 rounded-lg border border-gray-200 p-5">
      <h3 className="text-lg font-semibold">Two-step sign-in</h3>
      <p className="mt-1 text-sm text-gray-600">{status.enabled ? `On. Signing in asks for a code from your authenticator app. ${status.recoveryCodesLeft} recovery code${status.recoveryCodesLeft === 1 ? '' : 's'} left.` : 'Add a second step: after your password, sign-in asks for a 6-digit code from an authenticator app such as Google Authenticator or 1Password.'}</p>
      {err && <p role="alert" className="mt-2 text-sm text-red-600">{err}</p>}

      {step === 'idle' && (status.enabled
        ? <div className="mt-3 flex gap-4 text-sm"><button className="text-primary-700 underline" onClick={() => setStep('newcodes')}>New recovery codes</button><button className="text-red-700 underline" onClick={() => setStep('disable')}>Turn off</button></div>
        : <button className="mt-3 rounded-lg bg-primary-600 px-4 py-2 text-sm font-medium text-white hover:bg-primary-700" onClick={() => setStep('password')}>Turn on</button>)}

      {step === 'password' && (
        <form onSubmit={begin} className="mt-3 max-w-sm space-y-2"><label className="block text-sm">Confirm your password<input required type="password" autoComplete="current-password" className={input} value={password} onChange={e => setPassword(e.target.value)} /></label>
          <div className="flex gap-2"><button disabled={busy} className="rounded-lg bg-primary-600 px-4 py-2 text-sm font-medium text-white">Continue</button><button type="button" onClick={reset} className="px-3 text-sm text-gray-600">Cancel</button></div></form>
      )}

      {step === 'scan' && setup && (
        <form onSubmit={finish} className="mt-3 space-y-3 text-sm">
          <p>1. Scan this with your authenticator app, or type the key in by hand.</p>
          <div className="flex flex-wrap items-center gap-4"><img src={setup.qr} alt="QR code for your authenticator app" width={192} height={192} className="rounded border" /><div><div className="text-xs text-gray-500">Key</div><code className="break-all text-base font-semibold tracking-wider">{setup.secret.match(/.{1,4}/g)?.join(' ')}</code></div></div>
          <label className="block max-w-xs">2. Enter the 6-digit code it shows<input required inputMode="numeric" autoComplete="one-time-code" pattern="\d{6}" maxLength={6} className={input} value={code} onChange={e => setCode(e.target.value.replace(/\D/g, ''))} /></label>
          <div className="flex gap-2"><button disabled={busy || code.length !== 6} className="rounded-lg bg-primary-600 px-4 py-2 text-sm font-medium text-white">Turn on</button><button type="button" onClick={reset} className="px-3 text-gray-600">Cancel</button></div>
        </form>
      )}

      {step === 'codes' && (
        <div className="mt-3 space-y-2 text-sm">
          <p className="font-medium">Save these recovery codes somewhere safe. Each works once if you lose your phone. They will not be shown again.</p>
          <ul className="grid max-w-sm grid-cols-2 gap-1 font-mono">{codes.map(c => <li key={c}>{c}</li>)}</ul>
          <div className="flex gap-3"><button className="text-primary-700 underline" onClick={() => navigator.clipboard?.writeText(codes.join('\n')).catch(() => setErr('Copy did not work. Write them down instead.'))}>Copy</button><button className="rounded-lg bg-gray-900 px-4 py-1.5 text-white" onClick={reset}>I have saved them</button></div>
        </div>
      )}

      {(step === 'disable' || step === 'newcodes') && (
        <form onSubmit={step === 'disable' ? turnOff : fresh} className="mt-3 max-w-sm space-y-2">
          <label className="block text-sm">Password<input required type="password" autoComplete="current-password" className={input} value={password} onChange={e => setPassword(e.target.value)} /></label>
          <label className="block text-sm">Authenticator or recovery code<input required maxLength={20} autoComplete="one-time-code" className={input} value={code} onChange={e => setCode(e.target.value)} /></label>
          <div className="flex gap-2"><button disabled={busy} className={`rounded-lg px-4 py-2 text-sm font-medium text-white ${step === 'disable' ? 'bg-red-600' : 'bg-primary-600'}`}>{step === 'disable' ? 'Turn off' : 'Make new codes'}</button><button type="button" onClick={reset} className="px-3 text-sm text-gray-600">Cancel</button></div>
        </form>
      )}
    </section>
  );
}
