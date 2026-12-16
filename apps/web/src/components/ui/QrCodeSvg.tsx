import { useEffect, useState } from "react";
import QRCode from "qrcode";

interface QrCodeSvgProps {
  value: string;
  size?: number;
}

/**
 * Generates QR code strictly client-side via SVG data URL so TOTP secrets never leave the browser.
 */
export function QrCodeSvg({ value, size = 176 }: QrCodeSvgProps) {
  const [dataUrl, setDataUrl] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    QRCode.toDataURL(value, {
      width: size,
      margin: 2,
      errorCorrectionLevel: "M",
      color: {
        dark: "#0f172a",
        light: "#ffffff",
      },
    })
      .then((url) => {
        if (active) setDataUrl(url);
      })
      .catch(() => {
        if (active) setDataUrl(null);
      });

    return () => {
      active = false;
    };
  }, [value, size]);

  if (!dataUrl) {
    return (
      <div
        style={{ width: size, height: size }}
        className="flex items-center justify-center rounded-[8px] border border-[var(--border-subtle)] bg-white text-xs text-slate-500"
      >
        生成二维码中...
      </div>
    );
  }

  return (
    <img
      src={dataUrl}
      width={size}
      height={size}
      alt="MFA 验证器绑定二维码"
      className="rounded-[8px] border border-[var(--border-subtle)] bg-white p-1"
    />
  );
}
