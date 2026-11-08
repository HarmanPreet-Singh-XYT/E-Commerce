/**
 * The cart a logged-out visitor builds lives in this browser only (localStorage),
 * so reloads and new tabs keep it, and nothing is stored on the server until the
 * visitor checks out as a guest or signs in. Every access is guarded: storage can
 * be blocked, full, or hold something stale from an older version.
 */
const KEY = 'guestCart.v1';

export interface GuestCartLine {
  cartItemID: number;
  productID: number;
  productImg: string;
  productAlt: string;
  productName: string;
  productPrice: number;
  productColor: string;
  productSize: string;
  colorID: number;
  sizeID: number;
  quantity: number;
}

const valid = (l: any): l is GuestCartLine =>
  l && Number.isInteger(l.productID) && l.productID > 0 && Number.isInteger(l.colorID) && l.colorID >= 0
  && Number.isInteger(l.sizeID) && l.sizeID >= 0 && Number.isInteger(l.quantity) && l.quantity >= 1 && l.quantity <= 99
  && typeof l.productName === 'string';

export const loadGuestCart = (): GuestCartLine[] => {
  try {
    const raw = JSON.parse(localStorage.getItem(KEY) ?? '[]');
    return Array.isArray(raw) ? raw.filter(valid).slice(0, 50) : [];
  } catch {
    return [];
  }
};

export const saveGuestCart = (lines: GuestCartLine[]): void => {
  try {
    if (lines.length === 0) localStorage.removeItem(KEY);
    else localStorage.setItem(KEY, JSON.stringify(lines));
  } catch { /* storage unavailable: the in-memory cart still works for this page */ }
};

export const clearGuestCart = (): void => saveGuestCart([]);

/** The shape the API expects. */
export const toApiItems = (lines: GuestCartLine[]) =>
  lines.map(l => ({ productID: l.productID, colorID: l.colorID, sizeID: l.sizeID, quantity: l.quantity }));
