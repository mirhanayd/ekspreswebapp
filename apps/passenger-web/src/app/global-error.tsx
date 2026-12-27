'use client';

/** Shown when even the app shell fails, so it brings its own page and styles. */
export default function GlobalError() {
  return (
    <html lang="tr">
      <body
        style={{
          margin: 0,
          minHeight: '100dvh',
          display: 'grid',
          placeItems: 'center',
          padding: 24,
          boxSizing: 'border-box',
          background: '#F1F1EF',
          color: '#15161A',
          font: '16px/1.5 system-ui, sans-serif',
          textAlign: 'center',
        }}
      >
        <main style={{ maxWidth: 320 }}>
          <h1 style={{ margin: '0 0 8px', fontSize: 22 }}>Uygulama açılamadı</h1>
          <p style={{ margin: '0 0 20px', color: '#585D66' }}>
            Biletlerin hesabında duruyor. Biraz sonra tekrar dene.
          </p>
          <button
            type="button"
            onClick={() => window.location.reload()}
            style={{
              width: '100%',
              height: 56,
              border: 0,
              borderRadius: 18,
              background: '#C8231B',
              color: '#fff',
              font: '800 17px system-ui, sans-serif',
            }}
          >
            Tekrar dene
          </button>
        </main>
      </body>
    </html>
  );
}
