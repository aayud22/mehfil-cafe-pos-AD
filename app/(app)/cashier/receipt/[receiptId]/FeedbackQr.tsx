'use client';

import { QRCodeSVG } from 'qrcode.react';

/** Small QR on the receipt that opens the feedback page. */
export default function FeedbackQr({ url }: { url: string }) {
  return (
    <div className="flex flex-col items-center gap-1 pt-2">
      <div className="rounded bg-white p-1">
        <QRCodeSVG value={url} size={88} />
      </div>
      <p className="text-[10px]">Scan to rate your visit</p>
    </div>
  );
}
