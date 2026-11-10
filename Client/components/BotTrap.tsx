"use client"
import { useEffect, useState } from 'react';
import { getFormToken } from '@/app/api/formToken';

/**
 * Two hidden inputs for a public form: the signed token the API wants, and a trap field only a script fills in.
 * Put inside the <form>; read `form_token` and `hp_extra` from it when submitting.
 */
export default function BotTrap() {
  const [token, setToken] = useState('');
  useEffect(() => { let live = true; getFormToken().then(t => { if (live) setToken(t); }); return () => { live = false; }; }, []);
  return (
    <>
      <input type="hidden" name="form_token" value={token} readOnly />
      <div aria-hidden="true" style={{ position: 'absolute', left: '-10000px', width: 1, height: 1, overflow: 'hidden' }}>
        <label>Leave this empty<input type="text" name="hp_extra" tabIndex={-1} autoComplete="off" defaultValue="" /></label>
      </div>
    </>
  );
}
