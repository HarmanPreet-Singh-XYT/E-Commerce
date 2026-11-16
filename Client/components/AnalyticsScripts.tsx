'use client'
import { useEffect } from 'react';
import { fetchStoreInfo } from '@/app/api/storeInfo';

/** Loads the configured pixels only after consent. Every tag is injected once. */
export default function AnalyticsScripts({ nonce }: { nonce?: string }) {
  useEffect(() => {
    let loaded = false;
    const load = async () => {
      let consent = '';
      try { consent = localStorage.getItem('cookieConsent.v1') ?? ''; } catch { return; }
      if (consent !== 'accepted' || loaded) return;
      loaded = true;
      const info: any = await fetchStoreInfo();
      const a: any = info?.analytics ?? {};
      const head = document.head;
      const addScript = (attrs: Record<string, string>, code?: string) => {
        const s = document.createElement('script');
        if (nonce) s.nonce = nonce; // inline pixel code runs only with the page's nonce
        Object.entries(attrs).forEach(([k, v]) => s.setAttribute(k, v));
        if (code) s.textContent = code;
        head.appendChild(s);
      };
      if (a.gtm) addScript({}, `(function(w,d,s,l,i){w[l]=w[l]||[];w[l].push({'gtm.start':new Date().getTime(),event:'gtm.js'});var f=d.getElementsByTagName(s)[0],j=d.createElement(s),dl=l!='dataLayer'?'&l='+l:'';j.async=true;j.src='https://www.googletagmanager.com/gtm.js?id='+i+dl;f.parentNode.insertBefore(j,f);})(window,document,'script','dataLayer','${a.gtm.replace(/'/g, '')}');`);
      if (a.ga4) {
        addScript({ async: 'true', src: `https://www.googletagmanager.com/gtag/js?id=${encodeURIComponent(a.ga4)}` });
        addScript({}, `window.dataLayer=window.dataLayer||[];function gtag(){dataLayer.push(arguments);}gtag('js',new Date());gtag('config','${a.ga4.replace(/'/g, '')}');`);
      }
      if (a.meta) addScript({}, `!function(f,b,e,v,n,t,s){if(f.fbq)return;n=f.fbq=function(){n.callMethod?n.callMethod.apply(n,arguments):n.queue.push(arguments)};if(!f._fbq)f._fbq=n;n.push=n;n.loaded=!0;n.version='2.0';n.queue=[];t=b.createElement(e);t.async=!0;t.src=v;s=b.getElementsByTagName(e)[0];s.parentNode.insertBefore(t,s)}(window,document,'script','https://connect.facebook.net/en_US/fbevents.js');fbq('init','${a.meta.replace(/'/g, '')}');fbq('track','PageView');`);
      if (a.tiktok) addScript({}, `!function(w,d,t){w.TiktokAnalyticsObject=t;var ttq=w[t]=w[t]||[];ttq.methods=["page","track","identify","instances","debug","on","off","once","ready","alias","group","enableCookie","disableCookie"];ttq.setAndDefer=function(t,e){t[e]=function(){t.push([e].concat(Array.prototype.slice.call(arguments,0)))}};for(var i=0;i<ttq.methods.length;i++)ttq.setAndDefer(ttq,ttq.methods[i]);ttq.load=function(e,n){var r="https://analytics.tiktok.com/i18n/pixel/events.js";ttq._i=ttq._i||{};ttq._i[e]=[];ttq._i[e]._u=r;ttq._t=ttq._t||{};ttq._t[e]=+new Date;ttq._o=ttq._o||{};ttq._o[e]=n||{};var o=d.createElement("script");o.type="text/javascript";o.async=!0;o.src=r+"?sdkid="+e+"&lib="+t;var a=d.getElementsByTagName("script")[0];a.parentNode.insertBefore(o,a)};ttq.load('${a.tiktok.replace(/'/g, '')}');ttq.page();}(window,document,'ttq');`);
      if (a.plausible) addScript({ defer: 'true', 'data-domain': a.plausible, src: 'https://plausible.io/js/script.js' });
    };
    load();
    window.addEventListener('consent-changed', load);
    return () => window.removeEventListener('consent-changed', load);
  }, [nonce]);
  return null;
}
