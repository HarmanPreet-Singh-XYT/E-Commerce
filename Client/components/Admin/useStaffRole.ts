"use client"
import { useEffect, useState } from 'react';
import { adminMe } from '@/app/api/admin';

/**
 * 'admin' or 'support'. Starts as 'support' until the call returns, so admin-only
 * controls never flash on screen for a support user (admins see them a moment later).
 */
export function useStaffRole(): 'admin' | 'support' {
  const [role, setRole] = useState<'admin' | 'support'>('support');
  useEffect(() => { let live = true; adminMe().then(r => { if (live && r.status === 200) setRole(r.data?.role === 'support' ? 'support' : 'admin'); }); return () => { live = false; }; }, []);
  return role;
}
