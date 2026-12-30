import React, { useCallback, useEffect, useRef, useState } from 'react';
import QRCode from 'qrcode';
import jsQR from 'jsqr';
import { Camera, CameraOff, Upload, QrCode, CheckCircle2, AlertTriangle, Download } from 'lucide-react';

export function QrCodeDisplay({
  value,
  label,
  size = 180,
  allowDownload = false,
  downloadName = 'deptsync-qr.png',
}: {
  value: string;
  label?: string;
  size?: number;
  allowDownload?: boolean;
  downloadName?: string;
}) {
  const [dataUrl, setDataUrl] = useState<string>('');

  useEffect(() => {
    let active = true;
    QRCode.toDataURL(value, { width: size, margin: 2, errorCorrectionLevel: 'M' })
      .then((url) => {
        if (active) setDataUrl(url);
      })
      .catch(() => {
        if (active) setDataUrl('');
      });
    return () => {
      active = false;
    };
  }, [value, size]);

  return (
    <div className="inline-flex flex-col items-center gap-2 p-3 bg-white rounded-xl border border-slate-200 shadow-sm">
      {dataUrl ? (
        <img src={dataUrl} alt={label ?? 'QR Code'} width={size} height={size} className="rounded" />
      ) : (
        <div
          style={{ width: size, height: size }}
          className="flex items-center justify-center bg-slate-100 text-slate-400 text-xs rounded"
        >
          Generating QR...
        </div>
      )}
      {label && <p className="text-[11px] font-medium text-slate-700 text-center">{label}</p>}
      <p className="text-[10px] font-mono text-slate-500 break-all max-w-[220px] text-center select-all">{value}</p>
      {allowDownload && dataUrl && (
        <a
          href={dataUrl}
          download={downloadName}
          className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-medium rounded-md border border-slate-200 text-slate-700 hover:bg-slate-50"
        >
          <Download className="w-3 h-3" />
          <span>Save QR Image</span>
        </a>
      )}
    </div>
  );
}

type CameraDiagState = 'checking' | 'granted' | 'prompt' | 'denied' | 'unsupported' | 'unavailable';

export function QrScannerPanel({
  onDetected,
  title = 'Scan QR Code',
  subtitle = 'Use live camera, upload a QR image as backup, or verify with token lookup.',
  placeholder = 'Paste or scan QR verification token...',
  actionLabel = 'Verify QR',
  scanHint = 'Point camera steadily at the QR code',
  disabled = false,
  resetKey,
}: {
  onDetected: (token: string) => void | Promise<void>;
  title?: string;
  subtitle?: string;
  placeholder?: string;
  actionLabel?: string;
  scanHint?: string;
  disabled?: boolean;
  resetKey?: string | number;
}) {
  const [cameraActive, setCameraActive] = useState(false);
  const [cameraError, setCameraError] = useState<string | null>(null);
  const [cameraPermState, setCameraPermState] = useState<CameraDiagState>('checking');
  const [manualToken, setManualToken] = useState('');
  const [detectedMsg, setDetectedMsg] = useState<string | null>(null);

  const videoRef = useRef<HTMLVideoElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const rafRef = useRef<number | null>(null);

  const stopCamera = useCallback(() => {
    if (rafRef.current !== null) {
      cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
    }
    if (streamRef.current) {
      for (const track of streamRef.current.getTracks()) {
        track.stop();
      }
      streamRef.current = null;
    }
    if (videoRef.current) {
      videoRef.current.srcObject = null;
    }
    setCameraActive(false);
  }, []);

  useEffect(() => {
    let mounted = true;
    async function checkPerm() {
      if (!window.isSecureContext || !navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
        if (mounted) setCameraPermState('unsupported');
        return;
      }
      try {
        if (navigator.permissions && typeof navigator.permissions.query === 'function') {
          const status = await navigator.permissions.query({ name: 'camera' as PermissionName });
          if (mounted) setCameraPermState(status.state as CameraDiagState);
          status.onchange = () => {
            if (mounted) setCameraPermState(status.state as CameraDiagState);
          };
          return;
        }
      } catch {
        // Firefox / Safari may throw for 'camera' in Permissions.query
      }
      if (mounted) setCameraPermState('prompt');
    }
    checkPerm();

    const handleVis = () => {
      if (document.hidden) stopCamera();
    };
    document.addEventListener('visibilitychange', handleVis);
    return () => {
      mounted = false;
      document.removeEventListener('visibilitychange', handleVis);
      stopCamera();
    };
  }, [stopCamera]);

  useEffect(() => {
    if (disabled) {
      stopCamera();
    }
  }, [disabled, stopCamera]);

  useEffect(() => {
    if (resetKey !== undefined) {
      stopCamera();
      setDetectedMsg(null);
      setCameraError(null);
    }
  }, [resetKey, stopCamera]);

  function scanFrame() {
    const video = videoRef.current;
    const canvas = canvasRef.current;
    if (!video || !canvas || !streamRef.current) return;

    if (video.readyState === video.HAVE_ENOUGH_DATA) {
      canvas.width = video.videoWidth || 320;
      canvas.height = video.videoHeight || 240;
      const ctx = canvas.getContext('2d', { willReadFrequently: true });
      if (ctx) {
        ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
        const imageData = ctx.getImageData(0, 0, canvas.width, canvas.height);
        const code = jsQR(imageData.data, imageData.width, imageData.height, {
          inversionAttempts: 'attemptBoth',
        });
        if (code && code.data) {
          const detected = code.data.trim();
          stopCamera();
          setManualToken(detected);
          setDetectedMsg(`QR decoded: ${detected}`);
          onDetected(detected);
          return;
        }
      }
    }
    rafRef.current = requestAnimationFrame(scanFrame);
  }

  async function startCamera() {
    setCameraError(null);
    setDetectedMsg(null);
    if (!window.isSecureContext) {
      setCameraPermState('unsupported');
      setCameraError('Live camera requires a secure HTTPS context. Open the app over HTTPS or use Scan QR Image / Token Lookup below.');
      return;
    }
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
      setCameraPermState('unsupported');
      setCameraError('Camera API is not supported in this browser/environment. Use Scan QR Image or Token Lookup below.');
      return;
    }
    try {
      let stream: MediaStream;
      try {
        stream = await navigator.mediaDevices.getUserMedia({
          video: { facingMode: { ideal: 'environment' } },
          audio: false,
        });
      } catch (constraintErr) {
        if (constraintErr instanceof DOMException && constraintErr.name === 'OverconstrainedError') {
          stream = await navigator.mediaDevices.getUserMedia({ video: true, audio: false });
        } else {
          throw constraintErr;
        }
      }

      streamRef.current = stream;
      setCameraPermState('granted');
      setCameraActive(true);
      requestAnimationFrame(() => {
        if (videoRef.current) {
          videoRef.current.srcObject = stream;
          videoRef.current.play().catch(() => {});
          scanFrame();
        }
      });
    } catch (err) {
      const errName = err instanceof DOMException ? err.name : '';
      const errMsg = err instanceof Error ? err.message : '';
      const embeddedFrame = typeof window !== 'undefined' && window.self !== window.top;
      if (/policy/i.test(errMsg)) {
        setCameraPermState('denied');
        setCameraError(
          'Camera is disabled by the document permissions policy. Ensure the host/iframe permits camera="self" (e.g. iframe allow="camera; geolocation") or open the app in a standalone browser tab. Backup: use Scan QR Image or Token Lookup.'
        );
      } else if (errName === 'NotAllowedError' || errName === 'PermissionDeniedError' || /denied/i.test(errMsg)) {
        setCameraPermState('denied');
        setCameraError(
          embeddedFrame
            ? 'Camera permission denied or blocked by the embedded preview frame. Allow Camera in browser site settings (address bar lock icon), or open the app in a standalone tab where the parent frame does not restrict camera access. Backup: use Scan QR Image.'
            : 'Camera permission denied. Click the lock/camera icon in your browser address bar to allow Camera access, then click Start Camera Scan again. Backup: use Scan QR Image.'
        );
      } else if (errName === 'NotFoundError' || errName === 'DevicesNotFoundError') {
        setCameraPermState('unavailable');
        setCameraError('No camera device was detected on this terminal. Use Scan QR Image or Token Lookup below.');
      } else if (errName === 'NotReadableError') {
        setCameraPermState('unavailable');
        setCameraError('Camera hardware is currently in use by another app or tab. Close the other camera stream and retry, or use Scan QR Image.');
      } else {
        setCameraPermState('unavailable');
        setCameraError(
          errMsg
            ? `Camera unavailable (${errMsg}). Use Scan QR Image or Token Lookup below.`
            : 'Unable to start camera. Use Scan QR Image or Token Lookup below.'
        );
      }
    }
  }

  async function handleImageUpload(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    setCameraError(null);
    setDetectedMsg(null);
    const img = new Image();
    const url = URL.createObjectURL(file);
    img.onload = () => {
      URL.revokeObjectURL(url);
      const canvas = document.createElement('canvas');
      canvas.width = img.width;
      canvas.height = img.height;
      const ctx = canvas.getContext('2d');
      if (!ctx) {
        setCameraError('Could not read uploaded QR image.');
        return;
      }
      ctx.drawImage(img, 0, 0);
      const imageData = ctx.getImageData(0, 0, canvas.width, canvas.height);
      const code = jsQR(imageData.data, imageData.width, imageData.height, {
        inversionAttempts: 'attemptBoth',
      });
      if (code && code.data) {
        const detected = code.data.trim();
        setManualToken(detected);
        setDetectedMsg(`QR decoded from image: ${detected}`);
        onDetected(detected);
      } else {
        setCameraError('No valid QR code found in the selected image. Ensure the QR square is sharp and well-lit.');
      }
    };
    img.onerror = () => {
      URL.revokeObjectURL(url);
      setCameraError('Failed to decode uploaded image.');
    };
    img.src = url;
    e.target.value = '';
  }

  function handleManualSubmit(e: React.FormEvent) {
    e.preventDefault();
    const clean = manualToken.trim();
    if (!clean) return;
    setDetectedMsg(`Looking up token: ${clean}`);
    onDetected(clean);
  }

  const cameraBadgeText =
    cameraActive
      ? 'Camera Active (Scanning)'
      : cameraPermState === 'granted'
        ? 'Camera Permission Granted'
        : cameraPermState === 'denied'
          ? 'Camera Permission Blocked / Denied'
          : cameraPermState === 'unsupported'
            ? 'Camera API Unsupported'
            : cameraPermState === 'unavailable'
              ? 'Camera Hardware Unavailable'
              : 'Camera Ready (Permission Requested on Start)';

  return (
    <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/50 p-4 space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h3 className="text-sm font-semibold text-slate-900 dark:text-white flex items-center gap-1.5">
            <QrCode className="w-4 h-4 text-teal-600" />
            <span>{title}</span>
          </h3>
          <p className="text-xs text-slate-500">{subtitle}</p>
          <p className="text-[11px] text-slate-500 mt-0.5">
            Camera Status: <span className="font-medium text-slate-700 dark:text-slate-300">{cameraBadgeText}</span>
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {!cameraActive ? (
            <button
              type="button"
              disabled={disabled}
              onClick={startCamera}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg bg-[#0B1F3F] text-white hover:bg-[#133262] dark:bg-teal-600 dark:hover:bg-teal-700 cursor-pointer disabled:opacity-50"
            >
              <Camera className="w-3.5 h-3.5" />
              <span>Start Camera Scan</span>
            </button>
          ) : (
            <button
              type="button"
              onClick={stopCamera}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg bg-rose-600 text-white hover:bg-rose-700 cursor-pointer"
            >
              <CameraOff className="w-3.5 h-3.5" />
              <span>Stop Camera</span>
            </button>
          )}
          <label className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer">
            <Upload className="w-3.5 h-3.5 text-teal-600" />
            <span>Scan QR Image (Backup)</span>
            <input type="file" accept="image/*" onChange={handleImageUpload} className="hidden" disabled={disabled} />
          </label>
        </div>
      </div>

      {cameraError && (
        <p className="text-xs text-amber-800 dark:text-amber-300 bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800 rounded-lg px-3 py-2 flex items-start gap-2">
          <AlertTriangle className="w-3.5 h-3.5 mt-0.5 shrink-0" />
          <span>{cameraError}</span>
        </p>
      )}
      {detectedMsg && (
        <p className="text-xs text-emerald-700 dark:text-emerald-300 bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-800 rounded-lg px-3 py-2 flex items-center gap-1.5">
          <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
          <span className="font-mono break-all">{detectedMsg}</span>
        </p>
      )}

      {cameraActive && (
        <div className="relative rounded-lg overflow-hidden border border-teal-500 bg-black max-w-sm">
          <video ref={videoRef} playsInline muted className="w-full h-56 object-cover" />
          <canvas ref={canvasRef} className="hidden" />
          <div className="absolute inset-x-0 bottom-0 bg-black/70 text-white text-[11px] px-3 py-1.5 text-center">
            {scanHint}
          </div>
        </div>
      )}

      <form onSubmit={handleManualSubmit} className="flex flex-col sm:flex-row gap-2">
        <input
          type="text"
          value={manualToken}
          onChange={(e) => setManualToken(e.target.value)}
          placeholder={placeholder}
          className="flex-1 px-3 py-2 text-xs font-mono rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900"
        />
        <button
          type="submit"
          disabled={disabled || !manualToken.trim()}
          className="px-4 py-2 text-xs font-semibold rounded-lg bg-teal-600 text-white hover:bg-teal-700 disabled:opacity-50 cursor-pointer shrink-0"
        >
          {actionLabel}
        </button>
      </form>
    </div>
  );
}
