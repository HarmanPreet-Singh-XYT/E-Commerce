"use client"
import { useEffect, useState } from 'react';
import { adminMe } from '@/app/api/admin';

/** 'admin', 'support' or null while unknown. Support staff see the admin pages without the money, account and settings controls. */
export function useStaffRole(): 'admin' | 'support' | null {
  const [role, setRole] = useState<'admin' | 'support' | null>(null);
  useEffect(() => { let live = true; adminMe().then(r => { if (live && r.status === 200) setRole(r.data?.role === 'support' ? 'support' : 'admin'); }); return () => { live = false; }; }, []);
  return role;
}
