/** Carriers we can build a public tracking link for. */
const CARRIERS: Record<string, (n: string) => string> = {
  UPS: n => `https://www.ups.com/track?tracknum=${n}`,
  FedEx: n => `https://www.fedex.com/fedextrack/?trknbr=${n}`,
  USPS: n => `https://tools.usps.com/go/TrackConfirmAction?tLabels=${n}`,
  DHL: n => `https://www.dhl.com/global-en/home/tracking.html?tracking-id=${n}`,
  'Royal Mail': n => `https://www.royalmail.com/track-your-item#/tracking-results/${n}`,
};

export const CARRIER_NAMES = [...Object.keys(CARRIERS), 'Other'] as const;

/** Link to the carrier's tracking page, or null when the carrier is unknown/"Other" or the number looks unsafe. */
export const trackingUrl = (carrier: string | null | undefined, trackingNumber: string | null | undefined): string | null => {
  if (!carrier || !trackingNumber || !CARRIERS[carrier]) return null;
  // Tracking numbers are alphanumeric; refuse anything that could break out of the URL.
  if (!/^[A-Za-z0-9\-]{3,40}$/.test(trackingNumber)) return null;
  return CARRIERS[carrier](encodeURIComponent(trackingNumber));
};
