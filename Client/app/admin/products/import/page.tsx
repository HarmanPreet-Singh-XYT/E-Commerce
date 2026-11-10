"use client"
import { adminImportProducts } from '@/app/api/admin';
import ImportProducts from '@/components/Admin/ImportProducts';

export default function Page() { return <ImportProducts importFn={adminImportProducts} back="/admin/products" backLabel="Products" />; }
