const { build } = require('vite');
const react = require('@vitejs/plugin-react').default;
const path = require('path');
const fs = require('fs');

async function buildExtension() {
  const isProd = process.argv.includes('--prod');
  console.log(`--- Starting FastAC ${isProd ? 'PRODUCTION (Chrome Web Store)' : 'DEVELOPMENT'} Extension Build ---`);
  const rootDir = path.resolve(__dirname, '..');
  const outDir = path.resolve(rootDir, 'dist');

  // Load .env or .env.production
  const envFile = isProd ? '.env.production' : '.env';
  const envPath = path.resolve(rootDir, envFile);
  if (fs.existsSync(envPath)) {
    const envContent = fs.readFileSync(envPath, 'utf-8');
    envContent.split('\n').forEach((line) => {
      const match = line.match(/^\s*([\w.-]+)\s*=\s*(.*)?\s*$/);
      if (match) {
        const key = match[1];
        let val = (match[2] || '').trim();
        if (val.startsWith('"') && val.endsWith('"')) val = val.slice(1, -1);
        if (val.startsWith("'") && val.endsWith("'")) val = val.slice(1, -1);
        process.env[key] = val;
      }
    });
  }

  // Domain & Environment configuration from .env
  const defaultApiUrl = isProd ? 'https://fastac.onrender.com' : 'http://localhost:8000';
  const defaultWebUrl = isProd ? 'https://fastac.vercel.app' : 'http://localhost:3000';
  const envApiUrl = process.env.VITE_API_BASE_URL || defaultApiUrl;
  const envWebUrl = process.env.VITE_WEB_PORTAL_URL || defaultWebUrl;
  const envAllowedOrigins = process.env.VITE_ALLOWED_ORIGINS || '';
  const envPlatformMatches = process.env.VITE_PLATFORM_MATCHES || 'https://*.codechef.com/*,https://codechef.com/*';

  const pkgVersion = (() => {
    try {
      return JSON.parse(fs.readFileSync(path.resolve(rootDir, 'package.json'), 'utf-8')).version || '1.0.0';
    } catch {
      return '1.0.0';
    }
  })();

  const defineEnv = {
    'import.meta.env.PROD': JSON.stringify(isProd),
    'import.meta.env.DEV': JSON.stringify(!isProd),
    'import.meta.env.VITE_EXT_VERSION': JSON.stringify(pkgVersion),
    'import.meta.env.VITE_API_BASE_URL': JSON.stringify(envApiUrl),
    'import.meta.env.VITE_WEB_PORTAL_URL': JSON.stringify(envWebUrl),
    'import.meta.env.VITE_ALLOWED_ORIGINS': JSON.stringify(envAllowedOrigins),
    'import.meta.env.VITE_PLATFORM_MATCHES': JSON.stringify(envPlatformMatches),
  };
  console.log(`[+] API Target: ${envApiUrl}`);
  console.log(`[+] Portal Target: ${envWebUrl}`);
  console.log(`[+] Allowed Origins (.env): ${envAllowedOrigins || '(derived from API and Portal URLs)'}`);

  // Clean dist
  if (fs.existsSync(outDir)) {
    fs.rmSync(outDir, { recursive: true, force: true });
  }
  fs.mkdirSync(outDir, { recursive: true });

  // 1. Build UI HTML Pages (popup.html and sidepanel.html)
  console.log('[1/4] Building Popup and Sidepanel HTML bundles...');
  await build({
    root: rootDir,
    base: './',
    define: defineEnv,
    plugins: [react()],
    build: {
      outDir: outDir,
      emptyOutDir: false,
      rollupOptions: {
        input: {
          popup: path.resolve(rootDir, 'popup.html'),
          sidepanel: path.resolve(rootDir, 'sidepanel.html'),
        },
        output: {
          entryFileNames: 'assets/[name].js',
          chunkFileNames: 'assets/[name]-[hash].js',
          assetFileNames: 'assets/[name].[ext]',
        },
      },
    },
  });

  // 2. Build Background Service Worker (ES module)
  console.log('[2/4] Building Background Service Worker...');
  await build({
    root: rootDir,
    define: defineEnv,
    build: {
      outDir: outDir,
      emptyOutDir: false,
      lib: {
        entry: path.resolve(rootDir, 'src/background/service-worker.ts'),
        name: 'BackgroundWorker',
        formats: ['es'],
        fileName: () => 'background.js',
      },
    },
  });

  // 3. Build Content Script (IIFE, self-contained)
  console.log('[3/4] Building Content Script (Isolated World)...');
  await build({
    root: rootDir,
    define: defineEnv,
    build: {
      outDir: outDir,
      emptyOutDir: false,
      lib: {
        entry: path.resolve(rootDir, 'src/content/content.ts'),
        name: 'FastACContent',
        formats: ['iife'],
        fileName: () => 'content.js',
      },
    },
  });

  // 4. Build Main World Content Script (IIFE, self-contained)
  console.log('[4/4] Building Content-Main Script (MAIN World)...');
  await build({
    root: rootDir,
    define: defineEnv,
    build: {
      outDir: outDir,
      emptyOutDir: false,
      lib: {
        entry: path.resolve(rootDir, 'src/content/content-main.ts'),
        name: 'FastACContentMain',
        formats: ['iife'],
        fileName: () => 'content-main.js',
      },
    },
  });

  // 5. Dynamically synthesize environment-driven manifest.json
  const manifestSource = isProd ? 'manifests/manifest.prod.json' : 'manifests/manifest.dev.json';
  console.log(`[+] Synthesizing environment-driven manifest from ${manifestSource}...`);
  const manifestRaw = fs.readFileSync(path.resolve(rootDir, manifestSource), 'utf-8');
  const manifest = JSON.parse(manifestRaw);

  // Parse platform patterns from .env
  const platformPatterns = envPlatformMatches
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);

  // Collect host permissions dynamically from environment
  const hostPermissions = new Set(isProd ? (manifest.host_permissions || []) : []);
  platformPatterns.forEach((p) => hostPermissions.add(p));

  try {
    hostPermissions.add(`${new URL(envApiUrl).origin}/*`);
  } catch {}

  try {
    hostPermissions.add(`${new URL(envWebUrl).origin}/*`);
  } catch {}

  if (envAllowedOrigins) {
    envAllowedOrigins
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean)
      .forEach((entry) => {
        try {
          const origin = new URL(entry).origin;
          hostPermissions.add(`${origin}/*`);
        } catch {
          if (entry.includes('*')) hostPermissions.add(entry);
        }
      });
  }

  manifest.host_permissions = Array.from(hostPermissions);

  // Update content_scripts matches dynamically by entry role rather than fragile array indices
  if (Array.isArray(manifest.content_scripts)) {
    const webOrigins = [];
    try {
      webOrigins.push(`${new URL(envWebUrl).origin}/*`);
    } catch {}

    manifest.content_scripts = manifest.content_scripts.map((cs) => {
      const scripts = Array.isArray(cs.js) ? cs.js : [];
      if (scripts.includes('content.js')) {
        const merged = new Set(cs.matches || []);
        platformPatterns.forEach((p) => merged.add(p));
        webOrigins.forEach((o) => merged.add(o));
        return { ...cs, matches: Array.from(merged) };
      }
      if (scripts.includes('content-main.js')) {
        return { ...cs, matches: platformPatterns };
      }
      return cs;
    });
  }

  // Sync manifest version directly from package.json (Chrome MV3 single source of truth)
  const chromeManifestVer = pkgVersion.split('-')[0];
  if (chromeManifestVer) {
    manifest.version = chromeManifestVer;
  }

  fs.writeFileSync(
    path.resolve(outDir, 'manifest.json'),
    JSON.stringify(manifest, null, 2),
    'utf-8'
  );

  const iconsDir = path.resolve(outDir, 'icons');
  if (!fs.existsSync(iconsDir)) fs.mkdirSync(iconsDir, { recursive: true });
  fs.cpSync(path.resolve(rootDir, 'public/icons'), iconsDir, { recursive: true });

  console.log('✓ FastAC Extension successfully built in dist/');

  // Package production ZIP archive ready for Chrome Web Store upload (cross-platform pure Node)
  if (isProd) {
    console.log('[+] Creating clean production ZIP archive for Chrome Web Store...');
    const pkgJson = JSON.parse(fs.readFileSync(path.resolve(rootDir, 'package.json'), 'utf-8'));
    const version = pkgJson.version || '1.0.0';
    const zipName = `fastac-v${version}.zip`;
    const zipPath = path.resolve(rootDir, zipName);

    for (const stale of fs.readdirSync(rootDir)) {
      if (/^fastac-v.*\.zip$/i.test(stale)) {
        fs.rmSync(path.join(rootDir, stale), { force: true });
      }
    }

    try {
      const zlib = require('zlib');
      const crcTable = new Uint32Array(256);
      for (let i = 0; i < 256; i++) {
        let c = i;
        for (let k = 0; k < 8; k++) c = (c & 1) ? (0xedb88320 ^ (c >>> 1)) : (c >>> 1);
        crcTable[i] = c >>> 0;
      }
      const crc32 = (buf) => {
        let crc = 0xffffffff;
        for (let i = 0; i < buf.length; i++) {
          crc = crcTable[(crc ^ buf[i]) & 0xff] ^ (crc >>> 8);
        }
        return (crc ^ 0xffffffff) >>> 0;
      };

      const collectFiles = (dir, prefix = '') => {
        const entries = [];
        for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
          const full = path.join(dir, entry.name);
          const rel = prefix ? `${prefix}/${entry.name}` : entry.name;
          if (entry.isDirectory()) {
            entries.push(...collectFiles(full, rel));
          } else if (entry.isFile()) {
            entries.push({ rel, data: fs.readFileSync(full) });
          }
        }
        return entries;
      };

      const filesToZip = collectFiles(outDir);
      const localChunks = [];
      const centralChunks = [];
      let offset = 0;

      for (const file of filesToZip) {
        const nameBuf = Buffer.from(file.rel, 'utf-8');
        const compressed = zlib.deflateRawSync(file.data);
        const crc = crc32(file.data);

        const localHeader = Buffer.alloc(30);
        localHeader.writeUInt32LE(0x04034b50, 0);
        localHeader.writeUInt16LE(20, 4);
        localHeader.writeUInt16LE(0, 6);
        localHeader.writeUInt16LE(8, 8);
        localHeader.writeUInt16LE(0, 10);
        localHeader.writeUInt16LE(0, 12);
        localHeader.writeUInt32LE(crc, 14);
        localHeader.writeUInt32LE(compressed.length, 18);
        localHeader.writeUInt32LE(file.data.length, 22);
        localHeader.writeUInt16LE(nameBuf.length, 26);
        localHeader.writeUInt16LE(0, 28);

        localChunks.push(localHeader, nameBuf, compressed);

        const centralHeader = Buffer.alloc(46);
        centralHeader.writeUInt32LE(0x02014b50, 0);
        centralHeader.writeUInt16LE(20, 4);
        centralHeader.writeUInt16LE(20, 6);
        centralHeader.writeUInt16LE(0, 8);
        centralHeader.writeUInt16LE(8, 10);
        centralHeader.writeUInt16LE(0, 12);
        centralHeader.writeUInt16LE(0, 14);
        centralHeader.writeUInt32LE(crc, 16);
        centralHeader.writeUInt32LE(compressed.length, 20);
        centralHeader.writeUInt32LE(file.data.length, 24);
        centralHeader.writeUInt16LE(nameBuf.length, 28);
        centralHeader.writeUInt16LE(0, 30);
        centralHeader.writeUInt16LE(0, 32);
        centralHeader.writeUInt16LE(0, 34);
        centralHeader.writeUInt16LE(0, 36);
        centralHeader.writeUInt32LE(0, 38);
        centralHeader.writeUInt32LE(offset, 42);

        centralChunks.push(centralHeader, nameBuf);
        offset += localHeader.length + nameBuf.length + compressed.length;
      }

      const centralDirSize = centralChunks.reduce((acc, b) => acc + b.length, 0);
      const eocd = Buffer.alloc(22);
      eocd.writeUInt32LE(0x06054b50, 0);
      eocd.writeUInt16LE(0, 4);
      eocd.writeUInt16LE(0, 6);
      eocd.writeUInt16LE(filesToZip.length, 8);
      eocd.writeUInt16LE(filesToZip.length, 10);
      eocd.writeUInt32LE(centralDirSize, 12);
      eocd.writeUInt32LE(offset, 16);
      eocd.writeUInt16LE(0, 20);

      fs.writeFileSync(zipPath, Buffer.concat([...localChunks, ...centralChunks, eocd]));
      console.log(`✓ Production ZIP archive ready: ${zipName}`);

      // Also sync to frontend/public/downloads if present
      const downloadsDir = path.resolve(rootDir, '../frontend/public/downloads');
      if (!fs.existsSync(downloadsDir)) {
        fs.mkdirSync(downloadsDir, { recursive: true });
      }
      fs.copyFileSync(zipPath, path.resolve(downloadsDir, 'fastac-extension.zip'));
      console.log(`[+] Synced extension download to frontend/public/downloads/fastac-extension.zip`);
    } catch (zipErr) {
      console.warn('[!] Note: Automatic ZIP creation fallback:', zipErr.message);
    }
  }
}

buildExtension().catch((err) => {
  console.error('Build failed with error:', err);
  process.exit(1);
});
