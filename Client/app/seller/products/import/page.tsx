"use client"
import { sellerImportProducts } from '@/app/api/sellerCatalog';
import ImportProducts from '@/components/Admin/ImportProducts';

export default function Page() { return <ImportProducts importFn={sellerImportProducts} back="/seller/products" backLabel="Your products" />; }
