"use server"
// Same function names as the admin product screens use, pointed at the seller API, so the seller
// pages can reuse that UI. The server only lets a seller reach their own products.
import { sellerRequest } from '../../Helpers/sellerRequest';

export async function adminCategories() { return sellerRequest('get', '/categories'); }
export async function adminCreateProduct(p: Record<string, unknown>) { return sellerRequest('post', '/products', p); }
export async function adminProduct(id: number) { return sellerRequest('get', `/products/${id}`); }
export async function adminUpdateProduct(id: number, fields: { title?: string; price?: number; discount?: number; stock?: number }) { return sellerRequest('patch', `/products/${id}`, fields); }
export async function adminAdjustStock(id: number, delta: number) { return sellerRequest('post', `/products/${id}/stock`, { delta }); }
export async function adminArchiveProduct(id: number, archived: boolean) { return sellerRequest('post', `/products/${id}/archive`, { archived }); }
export async function adminSaveDetails(id: number, d: Record<string, unknown>) { return sellerRequest('patch', `/products/${id}/details`, d); }
export async function adminAddImage(id: number, link: string, alt: string, primary = false) { return sellerRequest('post', `/products/${id}/images`, { link, alt, primary }); }
export async function adminSetPrimaryImage(imageId: number) { return sellerRequest('post', `/images/${imageId}/primary`, {}); }
export async function adminDeleteImage(imageId: number) { return sellerRequest('delete', `/images/${imageId}`); }
export async function adminAddColor(id: number, name: string, cls: string) { return sellerRequest('post', `/products/${id}/colors`, { name, class: cls }); }
export async function adminUpdateColor(colorId: number, d: { name?: string; class?: string; stock?: number | null }) { return sellerRequest('patch', `/colors/${colorId}`, d); }
export async function adminDeleteColor(colorId: number) { return sellerRequest('delete', `/colors/${colorId}`); }
export async function adminAddSize(id: number, name: string, inStock: boolean) { return sellerRequest('post', `/products/${id}/sizes`, { name, inStock }); }
export async function adminUpdateSize(sizeId: number, d: { name?: string; inStock?: boolean; stock?: number | null }) { return sellerRequest('patch', `/sizes/${sizeId}`, d); }
export async function adminDeleteSize(sizeId: number) { return sellerRequest('delete', `/sizes/${sizeId}`); }
export async function adminDeleteProduct(id: number) { return sellerRequest('delete', `/products/${id}`); }
export async function adminUpdateImage(imageId: number, alt: string) { return sellerRequest('patch', `/images/${imageId}`, { alt }); }
export async function adminSetVariant(id: number, colorid: number, sizeid: number, d: { stock?: number | null; price?: number | null }) {
  return sellerRequest('put', `/products/${id}/variants`, { colorid, sizeid, ...d });
}
export async function adminDuplicateProduct(id: number) { return sellerRequest('post', `/products/${id}/duplicate`, {}); }
export async function sellerImportProducts(csv: string) { return sellerRequest('post', '/products/import', { csv }); }
