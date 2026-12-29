import type { CapacitorConfig } from '@capacitor/cli';

// ⚠️ PENTING: appId TIDAK BISA diganti setelah app pertama kali di-publish
// ke Play Store. Ganti ke domain/nama resmi client SEBELUM build production
// pertama. Format: reverse-domain, semua huruf kecil.
// Default: staging. Untuk development lokal, set CAP_SERVER_URL sebelum cap sync:
//   $env:CAP_SERVER_URL="http://localhost:3000"
const serverUrl = process.env.CAP_SERVER_URL || 'https://web-patrol.netlify.app';
console.log(`[capacitor] server.url = ${serverUrl}`);

const config: CapacitorConfig = {
  appId: 'com.webpatrol.app', // TODO: ganti sebelum publish pertama (immutable!)
  appName: 'Field ERP',
  webDir: 'public', // tidak dipakai di mode server.url, tapi tetap wajib diisi

  // Mode "live server": WebView Capacitor memuat app dari URL production
  // yang sudah di-deploy, BUKAN dari static export lokal. Ini dipilih karena
  // Next.js App Router pakai API routes server-side yang tidak cocok
  // di-static-export penuh.
  server: {
    url: serverUrl,
    cleartext: serverUrl.startsWith('http://'), // HTTP hanya untuk localhost
    androidScheme: 'https',
  },

  plugins: {
    SplashScreen: {
      launchShowDuration: 1500,
      backgroundColor: '#0f172a', // sesuaikan dengan warna brand dashboard (dark sidebar)
      androidSplashResourceName: 'splash',
      showSpinner: false,
    },
    PushNotifications: {
      presentationOptions: ['badge', 'sound', 'alert'],
    },
  },

  android: {
    allowMixedContent: false,
  },
};

export default config;
