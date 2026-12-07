import React, { useEffect, useState } from 'react';
import QRCode from 'qrcode';

interface QrCodeBoxProps {
  url: string;
  size?: number;
}

export const QrCodeBox: React.FC<QrCodeBoxProps> = ({ url, size = 210 }) => {
  const [dataUrl, setDataUrl] = useState<string>('');

  useEffect(() => {
    let cancelled = false;
    QRCode.toDataURL(url, {
      width: size,
      margin: 2,
      color: {
        dark: '#00f0ff',
        light: '#060812',
      },
    })
      .then((res) => {
        if (!cancelled) setDataUrl(res);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [url, size]);

  if (!dataUrl) {
    return (
      <div
        style={{
          width: size,
          height: size,
          display: 'grid',
          placeItems: 'center',
          borderRadius: 16,
          border: '1px solid var(--border-cyan)',
          color: 'var(--muted)',
        }}
      >
        Generating QR...
      </div>
    );
  }

  return (
    <img
      src={dataUrl}
      alt={`QR code for ${url}`}
      width={size}
      height={size}
      style={{
        borderRadius: 16,
        border: '1px solid var(--border-cyan)',
        boxShadow: '0 0 28px rgba(0, 240, 255, 0.25)',
      }}
    />
  );
};
