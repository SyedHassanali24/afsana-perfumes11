import { useEffect, useRef, useState } from "react";
import { Camera, ScanLine, X } from "lucide-react";

const FORMATS = ["ean_13", "ean_8", "upc_a", "upc_e", "code_128", "code_39", "itf", "qr_code"];

export default function BarcodeCameraScanner({ onDetected, onClose }) {
  const videoRef = useRef(null);
  const streamRef = useRef(null);
  const timerRef = useRef(null);
  const callbackRef = useRef(onDetected);
  const lastDetectedRef = useRef("");
  const [cameraState, setCameraState] = useState("starting");
  const [cameraMessage, setCameraMessage] = useState("");
  const [manualCode, setManualCode] = useState("");
  const [manualError, setManualError] = useState("");

  useEffect(() => { callbackRef.current = onDetected; }, [onDetected]);

  useEffect(() => {
    let cancelled = false;
    let detector = null;

    const stopCamera = () => {
      if (timerRef.current) window.clearTimeout(timerRef.current);
      timerRef.current = null;
      if (streamRef.current) streamRef.current.getTracks().forEach((track) => track.stop());
      streamRef.current = null;
    };

    const scanFrame = async () => {
      if (cancelled || !detector || !videoRef.current || videoRef.current.readyState < 2) {
        if (!cancelled) timerRef.current = window.setTimeout(scanFrame, 180);
        return;
      }
      try {
        const results = await detector.detect(videoRef.current);
        const code = results?.find((result) => result.rawValue)?.rawValue?.trim();
        if (code && code !== lastDetectedRef.current) {
          lastDetectedRef.current = code;
          const matched = callbackRef.current?.(code);
          if (matched) return;
          setCameraMessage("No available stock item matches that barcode. Try another label or enter the SKU below.");
        }
      } catch {
        setCameraMessage("Could not read this frame. Keep the barcode flat and in good light.");
      }
      if (!cancelled) timerRef.current = window.setTimeout(scanFrame, 180);
    };

    const startCamera = async () => {
      if (!navigator.mediaDevices?.getUserMedia) {
        setCameraState("unavailable");
        setCameraMessage("Camera access requires a secure HTTPS page and a supported browser. You can still enter a barcode or SKU below.");
        return;
      }
      const Detector = window.BarcodeDetector;
      if (!Detector) {
        setCameraState("unavailable");
        setCameraMessage("Live barcode detection is not supported by this browser. Enter the barcode or SKU below instead.");
        return;
      }
      try {
        const supported = typeof Detector.getSupportedFormats === "function"
          ? await Detector.getSupportedFormats()
          : FORMATS;
        const formats = FORMATS.filter((format) => supported.includes(format));
        if (!formats.length) throw new Error("No supported barcode formats.");
        detector = new Detector({ formats });
        const stream = await navigator.mediaDevices.getUserMedia({
          audio: false,
          video: { facingMode: { ideal: "environment" }, width: { ideal: 1280 }, height: { ideal: 720 } },
        });
        if (cancelled) {
          stream.getTracks().forEach((track) => track.stop());
          return;
        }
        streamRef.current = stream;
        if (!videoRef.current) throw new Error("Camera preview is unavailable.");
        videoRef.current.srcObject = stream;
        await videoRef.current.play();
        if (cancelled) return;
        setCameraState("scanning");
        scanFrame();
      } catch (error) {
        stopCamera();
        setCameraState("unavailable");
        setCameraMessage(error?.name === "NotAllowedError"
          ? "Camera permission was denied. Allow camera access in the browser, or enter the barcode / SKU below."
          : "The camera could not start on this device. Enter the barcode or SKU below.");
      }
    };

    startCamera();
    return () => {
      cancelled = true;
      stopCamera();
    };
  }, []);

  const submitManual = (event) => {
    event.preventDefault();
    const code = manualCode.trim();
    if (!code) {
      setManualError("Enter a barcode or SKU.");
      return;
    }
    lastDetectedRef.current = "";
    const matched = callbackRef.current?.(code);
    if (matched) {
      setManualCode("");
      setManualError("");
    } else {
      setManualError("No available stock item matches this barcode or SKU.");
    }
  };

  return (
    <div className="fixed inset-0 z-[100] flex items-center justify-center bg-black/65 p-4" role="dialog" aria-modal="true" aria-label="Scan a product barcode">
      <div className="w-full max-w-xl overflow-hidden rounded-2xl border border-white/10 bg-[#181323] text-white shadow-2xl">
        <div className="flex items-center justify-between gap-3 border-b border-white/10 px-5 py-4">
          <div className="flex items-center gap-3"><span className="grid h-10 w-10 place-items-center rounded-xl bg-white/10 text-[#c9b9f4]"><ScanLine className="h-5 w-5"/></span><div><h2 className="font-semibold">Scan product barcode</h2><p className="mt-0.5 text-xs text-white/60">Match an item in your available stock</p></div></div>
          <button type="button" onClick={onClose} className="rounded-lg p-2 text-white/70 hover:bg-white/10 hover:text-white" aria-label="Close barcode scanner"><X className="h-5 w-5"/></button>
        </div>
        <div className="space-y-4 p-5">
          <div className="relative overflow-hidden rounded-xl border border-white/10 bg-black">
            <video ref={videoRef} muted playsInline className={"aspect-video w-full object-cover " + (cameraState === "scanning" ? "" : "hidden")}/>
            {cameraState !== "scanning" && <div className="flex aspect-video flex-col items-center justify-center gap-2 px-5 text-center text-white/60"><Camera className="h-9 w-9"/><p className="text-sm">{cameraState === "starting" ? "Starting camera…" : "Camera scanning unavailable"}</p></div>}
            {cameraState === "scanning" && <div className="pointer-events-none absolute inset-0 flex items-center justify-center"><div className="h-24 w-[78%] rounded-xl border-2 border-[#c9b9f4] shadow-[0_0_0_999px_rgba(0,0,0,.25)]"/></div>}
          </div>
          {cameraMessage && <p role="status" className="rounded-xl bg-white/10 px-3 py-2 text-xs text-white/75">{cameraMessage}</p>}
          <form onSubmit={submitManual} className="space-y-2">
            <label className="block text-sm font-medium text-white/85" htmlFor="barcode-manual-code">Or enter barcode / SKU</label>
            <div className="flex flex-col gap-2 sm:flex-row"><input id="barcode-manual-code" autoFocus type="text" inputMode="text" autoComplete="off" value={manualCode} onChange={(e) => { setManualCode(e.target.value); setManualError(""); }} placeholder="Scan with a USB reader or type here" className="min-w-0 flex-1 rounded-xl border border-white/15 bg-white/10 px-4 py-3 text-sm text-white outline-none placeholder:text-white/35 focus:border-[#c9b9f4]"/><button className="inline-flex items-center justify-center gap-2 rounded-xl bg-[#d7c8ff] px-4 py-3 text-sm font-semibold text-[#261a3b] hover:bg-white" type="submit">Find item</button></div>
            {manualError && <p role="alert" className="text-xs text-rose-300">{manualError}</p>}
          </form>
          <p className="text-[11px] leading-relaxed text-white/45">Camera access is used only while this window is open. The live feed is processed in your browser and is not uploaded or recorded.</p>
        </div>
      </div>
    </div>
  );
}
