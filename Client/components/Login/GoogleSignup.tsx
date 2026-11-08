import React, { useEffect, useState } from 'react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import useAuth from '@/controllers/Authentication'
import { googleCompleteHandler } from '@/app/api/googleAuth'

interface Pending { token: string; email: string; name: string }

/** Second step of "Sign up with Google": Google vouched for the email, we still need a phone number and a birthday. */
const GoogleSignup = () => {
  const router = useRouter();
  const { checkSession } = useAuth();
  const [pending, setPending] = useState<Pending | null>(null);
  const [ready, setReady] = useState(false);
  const [busy, setBusy] = useState(false);
  const [promotional, setPromotional] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    try {
      const raw = sessionStorage.getItem('googleSignup');
      if (raw) setPending(JSON.parse(raw));
    } catch { /* storage unavailable: treated as "no pending sign-up" below */ }
    setReady(true);
  }, []);

  async function submit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (!pending) return;
    const f = e.currentTarget;
    setBusy(true);
    setError(null);
    const r = await googleCompleteHandler({
      signupToken: pending.token,
      mobile_number: (f.elements.namedItem('mobilenum') as HTMLInputElement).value,
      dob: (f.elements.namedItem('dob') as HTMLInputElement).value,
      promotional,
    });
    if (r.status === 200) {
      try { sessionStorage.removeItem('googleSignup'); } catch {}
      await checkSession();
      router.push('/');
      return;
    }
    setBusy(false);
    setError(
      r.status === 401 ? 'Your Google sign-up expired. Please go back and try again.'
      : r.status === 409 ? (r.data?.error ?? 'That phone number is already registered. Try signing in instead.')
      : r.status === 400 ? 'Please check your phone number (7 to 15 digits) and date of birth.'
      : 'We could not create your account. Please try again.');
  }

  if (!ready) return null;
  if (!pending) {
    return (
      <main className="flex min-h-screen items-center justify-center bg-gray-50 p-6">
        <div className="max-w-md rounded-xl bg-white p-8 text-center shadow">
          <h1 className="text-xl font-semibold text-gray-900">Nothing to finish here</h1>
          <p className="mt-2 text-sm text-gray-600">Start from the sign-in page and choose Google.</p>
          <Link href="/sign-in" className="mt-5 inline-block rounded-lg bg-primary-600 px-5 py-2 text-sm font-medium text-white">Go to sign in</Link>
        </div>
      </main>
    );
  }
  return (
    <main className="flex min-h-screen items-center justify-center bg-gray-50 p-6">
      <form onSubmit={submit} className="w-full max-w-md space-y-4 rounded-xl bg-white p-8 shadow">
        <h1 className="text-xl font-bold text-gray-900">Finish creating your account</h1>
        <p className="text-sm text-gray-600">Google confirmed <strong>{pending.email}</strong>. We just need two more details.</p>
        <div>
          <label htmlFor="mobilenum" className="mb-2 block text-sm font-medium text-gray-900">Mobile number</label>
          <input id="mobilenum" name="mobilenum" required type="tel" autoComplete="tel" inputMode="tel" maxLength={20} pattern="\+?[0-9][0-9 ()\-]{5,18}[0-9]" title="7-15 digits, an optional leading +" className="block w-full rounded-lg border border-gray-300 bg-gray-50 p-2.5 text-sm text-gray-900" />
        </div>
        <div>
          <label htmlFor="dob" className="mb-2 block text-sm font-medium text-gray-900">Date of birth</label>
          <input id="dob" name="dob" required type="date" autoComplete="bday" className="block w-full rounded-lg border border-gray-300 bg-gray-50 p-2.5 text-sm text-gray-900" />
        </div>
        <label className="flex items-start gap-2 text-sm text-gray-600">
          <input type="checkbox" checked={promotional} onChange={e => setPromotional(e.target.checked)} className="mt-1" />
          Email me offers and updates (optional)
        </label>
        <p className="text-xs text-gray-500">By creating an account you agree to our <Link className="font-medium text-primary-700" href="/policy/terms&conditions">Terms &amp; Conditions</Link> and <Link className="font-medium text-primary-700" href="/policy/privacypolicy">Privacy Policy</Link>.</p>
        {error && <p role="alert" className="text-sm text-red-600">{error}</p>}
        <button type="submit" disabled={busy} className="w-full rounded-lg bg-primary-600 px-5 py-2.5 text-sm font-medium text-white hover:bg-primary-700 disabled:opacity-50">{busy ? 'Creating your account...' : 'Create my account'}</button>
        <p className="text-center text-sm text-gray-500"><Link href="/sign-in" className="hover:underline">Back to sign in</Link></p>
      </form>
    </main>
  );
}

export default GoogleSignup
