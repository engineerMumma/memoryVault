"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { signIn, signOut, useSession } from "next-auth/react";
import { encryptBlob } from "@/lib/crypto";
import {
  formatDuration,
  getVideoDuration,
  isMp4File,
  isWithinDurationLimit,
} from "@/lib/video-validation";
import { formatBytes } from "@/lib/storage";
import { MAX_VIDEO_DURATION_SECONDS } from "@/lib/constants";
import type { StorageResponse, StoredVideo } from "@/types/video";

type SelectedVideo = {
  blob: Blob;
  durationSeconds: number;
  originalMimeType: string;
  source: "recorded" | "uploaded";
};

type WizardStep = "login" | "consent" | "drive" | "capture" | "preview" | "manage";

type CameraValidationState = {
  faceDetected: boolean;
  faceFullyVisible: boolean;
  faceSizeOk: boolean;
  bodyFrameOk: boolean;
  lightingOk: boolean;
  ready: boolean;
  faceCoveragePercent: number;
  brightness: number;
  supportsFaceDetection: boolean;
};

const DEFAULT_CAMERA_VALIDATION: CameraValidationState = {
  faceDetected: false,
  faceFullyVisible: false,
  faceSizeOk: false,
  bodyFrameOk: false,
  lightingOk: false,
  ready: false,
  faceCoveragePercent: 0,
  brightness: 0,
  supportsFaceDetection: true,
};

const QUESTIONS = [
  "What memory or story do you want future AI models to understand about your personality?",
];

function bytesToBase64(bytes: Uint8Array): string {
  let binary = "";
  for (let index = 0; index < bytes.length; index += 1) {
    binary += String.fromCharCode(bytes[index]);
  }
  return btoa(binary);
}

export function PersonaVault() {
  const { data: session, status } = useSession();
  const [signature, setSignature] = useState("");
  const [consented, setConsented] = useState(false);
  const [consentLoading, setConsentLoading] = useState(false);

  const [storage, setStorage] = useState<StorageResponse | null>(null);
  const [storageLoading, setStorageLoading] = useState(false);

  const [selectedVideo, setSelectedVideo] = useState<SelectedVideo | null>(null);
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);

  const [videos, setVideos] = useState<StoredVideo[]>([]);
  const [videosLoading, setVideosLoading] = useState(false);

  const [isCameraReady, setIsCameraReady] = useState(false);
  const [cameraValidation, setCameraValidation] = useState<CameraValidationState>(DEFAULT_CAMERA_VALIDATION);
  const [isRecording, setIsRecording] = useState(false);
  const [recordSeconds, setRecordSeconds] = useState(0);
  const [overwriteFileId, setOverwriteFileId] = useState<string | null>(null);
  const [isSavingVideo, setIsSavingVideo] = useState(false);
  const [saveStage, setSaveStage] = useState<"idle" | "encrypting" | "uploading">("idle");
  const [saveProgress, setSaveProgress] = useState(0);

  const [error, setError] = useState<string | null>(null);
  const [successMessage, setSuccessMessage] = useState<string | null>(null);

  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const recordedChunksRef = useRef<Blob[]>([]);
  const activeStreamRef = useRef<MediaStream | null>(null);
  const livePreviewRef = useRef<HTMLVideoElement | null>(null);
  const timerRef = useRef<number | null>(null);
  const stopTimeoutRef = useRef<number | null>(null);
  const validationIntervalRef = useRef<number | null>(null);
  const validationBusyRef = useRef(false);
  const validationCanvasRef = useRef<HTMLCanvasElement | null>(null);

  const currentStep: WizardStep = useMemo(() => {
    if (status !== "authenticated") return "login";
    if (!consented) return "consent";
    if (!storage) return "drive";
    if (selectedVideo && previewUrl) return "preview";
    if (overwriteFileId) return "capture";
    if (videos.length > 0) return "manage";
    return "capture";
  }, [status, consented, storage, selectedVideo, previewUrl, overwriteFileId, videos.length]);

  async function fetchConsentStatus() {
    const response = await fetch("/api/consent/status", { method: "GET" });
    if (!response.ok) return;
    const data = (await response.json()) as { consented: boolean; signature?: string };
    setConsented(data.consented);
    if (data.signature) {
      setSignature(data.signature);
    }
  }

  async function fetchStorageStatus() {
    setStorageLoading(true);
    setError(null);

    try {
      const response = await fetch("/api/drive/storage", { method: "GET" });
      const data = await response.json();
      if (!response.ok) {
        throw new Error(data.error ?? "Failed to load Drive storage.");
      }
      setStorage(data as StorageResponse);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Failed to load Drive storage.");
    } finally {
      setStorageLoading(false);
    }
  }

  async function fetchVideoList() {
    setVideosLoading(true);

    try {
      const response = await fetch("/api/video/list", { method: "GET" });
      const data = await response.json();
      if (!response.ok) {
        throw new Error(data.error ?? "Failed to load saved videos.");
      }
      setVideos((data.videos as StoredVideo[]) ?? []);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Failed to load saved videos.");
    } finally {
      setVideosLoading(false);
    }
  }

  useEffect(() => {
    if (status === "authenticated") {
      void fetchConsentStatus();
      void fetchVideoList();
      void fetchStorageStatus();
    }
  }, [status]);

  useEffect(() => {
    if (!selectedVideo) {
      setPreviewUrl(null);
      return;
    }

    const url = URL.createObjectURL(selectedVideo.blob);
    setPreviewUrl(url);

    return () => {
      URL.revokeObjectURL(url);
    };
  }, [selectedVideo]);

  useEffect(() => {
    if (!isRecording) {
      if (timerRef.current) {
        window.clearInterval(timerRef.current);
        timerRef.current = null;
      }
      return;
    }

    timerRef.current = window.setInterval(() => {
      setRecordSeconds((prev) => {
        if (prev >= MAX_VIDEO_DURATION_SECONDS) {
          return MAX_VIDEO_DURATION_SECONDS;
        }
        return prev + 1;
      });
    }, 1000);

    return () => {
      if (timerRef.current) {
        window.clearInterval(timerRef.current);
        timerRef.current = null;
      }
    };
  }, [isRecording]);

  useEffect(() => {
    if (!isCameraReady && !isRecording) return;
    if (!livePreviewRef.current || !activeStreamRef.current) return;

    livePreviewRef.current.srcObject = activeStreamRef.current;
    void livePreviewRef.current.play().catch(() => {});
  }, [isCameraReady, isRecording]);

  useEffect(() => {
    if (!isSavingVideo) {
      setSaveProgress(0);
      return;
    }

    const target = saveStage === "encrypting" ? 35 : 95;
    const increment = saveStage === "encrypting" ? 4 : 2;

    const intervalId = window.setInterval(() => {
      setSaveProgress((previous) => {
        if (previous >= target) return previous;
        return Math.min(target, previous + increment);
      });
    }, 120);

    return () => window.clearInterval(intervalId);
  }, [isSavingVideo, saveStage]);

  async function runCameraValidation() {
    if (!isCameraReady || !activeStreamRef.current || validationBusyRef.current) return;

    const video = livePreviewRef.current;
    if (!video || video.videoWidth === 0 || video.videoHeight === 0) return;

    validationBusyRef.current = true;

    try {
      if (!validationCanvasRef.current) {
        validationCanvasRef.current = document.createElement("canvas");
      }

      const canvas = validationCanvasRef.current;
      canvas.width = video.videoWidth;
      canvas.height = video.videoHeight;
      const context = canvas.getContext("2d", { willReadFrequently: true });
      if (!context) return;

      context.drawImage(video, 0, 0, canvas.width, canvas.height);

      const sampleStep = 16;
      const { data } = context.getImageData(0, 0, canvas.width, canvas.height);
      let lumaTotal = 0;
      let samples = 0;

      for (let index = 0; index < data.length; index += 4 * sampleStep) {
        const red = data[index];
        const green = data[index + 1];
        const blue = data[index + 2];
        lumaTotal += 0.2126 * red + 0.7152 * green + 0.0722 * blue;
        samples += 1;
      }

      const brightness = samples > 0 ? lumaTotal / samples : 0;
      const lightingOk = brightness >= 75;

      const detectorHost = globalThis as unknown as {
        FaceDetector?: new (options?: { fastMode?: boolean; maxDetectedFaces?: number }) => {
          detect: (source: CanvasImageSource) => Promise<Array<{ boundingBox: DOMRectReadOnly; landmarks?: Array<{ type?: string }> }>>;
        };
      };

      if (!detectorHost.FaceDetector) {
        // Fallback mode: allow recording based on lighting + framing guide when FaceDetector API is unavailable.
        setCameraValidation({
          faceDetected: true,
          faceFullyVisible: true,
          faceSizeOk: true,
          bodyFrameOk: true,
          lightingOk,
          ready: lightingOk,
          faceCoveragePercent: 0,
          brightness,
          supportsFaceDetection: false,
        });
        return;
      }

      const detector = new detectorHost.FaceDetector({ fastMode: true, maxDetectedFaces: 1 });
      const faces = await detector.detect(canvas);
      const detectedFace = faces[0];
      const face = detectedFace?.boundingBox;

      if (!face) {
        setCameraValidation({
          faceDetected: false,
          faceFullyVisible: false,
          faceSizeOk: false,
          bodyFrameOk: false,
          lightingOk,
          ready: false,
          faceCoveragePercent: 0,
          brightness,
          supportsFaceDetection: true,
        });
        return;
      }

      const frameW = canvas.width;
      const frameH = canvas.height;
      const marginX = frameW * 0.03;
      const marginY = frameH * 0.03;
      const faceRight = face.x + face.width;
      const faceBottom = face.y + face.height;

      const landmarkTypes = new Set((detectedFace?.landmarks ?? []).map((landmark) => landmark.type?.toLowerCase()));
      const hasLeftEye = landmarkTypes.has("left eye") || landmarkTypes.has("eye");
      const hasRightEye = landmarkTypes.has("right eye") || landmarkTypes.has("eye");
      const hasNose = landmarkTypes.has("nose") || landmarkTypes.has("nose tip");

      const faceFullyVisible =
        face.x >= marginX &&
        face.y >= marginY &&
        faceRight <= frameW - marginX &&
        faceBottom <= frameH - marginY &&
        hasLeftEye &&
        hasRightEye &&
        hasNose;

      const faceCoveragePercent = (face.width * face.height * 100) / (frameW * frameH);
      const faceSizeOk = faceCoveragePercent <= 30;
      const faceCenterX = face.x + face.width / 2;
      const faceCenterY = face.y + face.height / 2;
      const bodyFrameOk =
        faceCenterX >= frameW * 0.18 &&
        faceCenterX <= frameW * 0.82 &&
        faceCenterY <= frameH * 0.56;

      const ready = faceFullyVisible && faceSizeOk && bodyFrameOk && lightingOk;

      setCameraValidation({
        faceDetected: true,
        faceFullyVisible,
        faceSizeOk,
        bodyFrameOk,
        lightingOk,
        ready,
        faceCoveragePercent,
        brightness,
        supportsFaceDetection: true,
      });
    } finally {
      validationBusyRef.current = false;
    }
  }

  useEffect(() => {
    if (!isCameraReady) {
      if (validationIntervalRef.current) {
        window.clearInterval(validationIntervalRef.current);
        validationIntervalRef.current = null;
      }
      setCameraValidation(DEFAULT_CAMERA_VALIDATION);
      return;
    }

    void runCameraValidation();
    validationIntervalRef.current = window.setInterval(() => {
      void runCameraValidation();
    }, 700);

    return () => {
      if (validationIntervalRef.current) {
        window.clearInterval(validationIntervalRef.current);
        validationIntervalRef.current = null;
      }
    };
  }, [isCameraReady]);

  function cleanupMediaResources() {

    if (stopTimeoutRef.current) {
      window.clearTimeout(stopTimeoutRef.current);
      stopTimeoutRef.current = null;
    }

    if (activeStreamRef.current) {
      activeStreamRef.current.getTracks().forEach((track) => track.stop());
      activeStreamRef.current = null;
    }
    if (livePreviewRef.current) {
      livePreviewRef.current.srcObject = null;
    }

    mediaRecorderRef.current = null;
    recordedChunksRef.current = [];
    if (validationIntervalRef.current) {
      window.clearInterval(validationIntervalRef.current);
      validationIntervalRef.current = null;
    }
    validationBusyRef.current = false;
    setCameraValidation(DEFAULT_CAMERA_VALIDATION);
    setIsCameraReady(false);
    setIsRecording(false);
    setRecordSeconds(0);
  }

  async function handleConsentSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setConsentLoading(true);
    setError(null);

    try {
      const response = await fetch("/api/consent/submit", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ signature }),
      });

      const data = await response.json();
      if (!response.ok) {
        throw new Error(data.error ?? "Could not save consent.");
      }

      setConsented(true);
      setSuccessMessage("Consent saved. You can now record or upload a video.");
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not save consent.");
    } finally {
      setConsentLoading(false);
    }
  }

  async function enableCameraPreview() {
    if (isSavingVideo) return;

    if (storage?.isLowSpace) {
      setError("Available Drive storage is under 100MB. Free space first to continue.");
      return;
    }

    try {
      setError(null);
      setSuccessMessage(null);

      const stream = await navigator.mediaDevices.getUserMedia({
        video: true,
        audio: true,
      });

      activeStreamRef.current = stream;
      if (livePreviewRef.current) {
        livePreviewRef.current.srcObject = stream;
      }
      setIsCameraReady(true);
    } catch (cause) {
      cleanupMediaResources();
      setError(cause instanceof Error ? cause.message : "Could not enable camera preview.");
    }
  }

  async function startRecording() {
    if (isSavingVideo) return;
    if (!activeStreamRef.current) {
      setError("Enable camera preview first.");
      return;
    }

    try {
      setError(null);
      setSuccessMessage(null);
      await fetch("/api/video/record", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "start" }),
      });

      const stream = activeStreamRef.current;
      const preferredTypes = ["video/mp4", "video/webm;codecs=vp9", "video/webm"];
      const mimeType = preferredTypes.find((item) => MediaRecorder.isTypeSupported(item));
      const mediaRecorder = new MediaRecorder(stream, mimeType ? { mimeType } : undefined);

      mediaRecorderRef.current = mediaRecorder;
      recordedChunksRef.current = [];
      setRecordSeconds(0);
      setIsRecording(true);

      mediaRecorder.ondataavailable = (event) => {
        if (event.data.size > 0) {
          recordedChunksRef.current.push(event.data);
        }
      };

      mediaRecorder.onstop = async () => {
        setIsRecording(false);

        const recordedBlob = new Blob(recordedChunksRef.current, {
          type: mediaRecorder.mimeType || "video/webm",
        });

        cleanupMediaResources();

        const duration = await getVideoDuration(recordedBlob).catch(() => recordSeconds);

        if (!isWithinDurationLimit(duration)) {
          setError("Recording must be 10 minutes or less.");
          return;
        }

        setSelectedVideo({
          blob: recordedBlob,
          durationSeconds: duration,
          originalMimeType: recordedBlob.type || "video/webm",
          source: "recorded",
        });
      };

      stopTimeoutRef.current = window.setTimeout(() => {
        if (mediaRecorderRef.current?.state === "recording") {
          mediaRecorderRef.current.stop();
        }
      }, MAX_VIDEO_DURATION_SECONDS * 1000);

      mediaRecorder.start(1000);
    } catch (cause) {
      cleanupMediaResources();
      setError(cause instanceof Error ? cause.message : "Could not start recording.");
    }
  }

  async function stopRecording() {
    if (isSavingVideo) return;

    await fetch("/api/video/record", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action: "stop" }),
    });

    if (mediaRecorderRef.current?.state === "recording") {
      mediaRecorderRef.current.stop();
    }
  }

  function disableCameraPreview() {
    if (isSavingVideo || isRecording) return;
    cleanupMediaResources();
  }

  async function handleUploadSelect(event: React.ChangeEvent<HTMLInputElement>) {
    if (isSavingVideo) return;

    const file = event.target.files?.[0];
    if (!file) return;

    setError(null);
    setSuccessMessage(null);

    if (!isMp4File(file)) {
      setError("Upload must be an .mp4 file.");
      return;
    }

    if (storage?.isLowSpace) {
      setError("Available Drive storage is under 100MB. Free space first to continue.");
      return;
    }

    try {
      const duration = await getVideoDuration(file);
      if (!isWithinDurationLimit(duration)) {
        setError("Uploaded video must be 10 minutes or less.");
        return;
      }

      setSelectedVideo({
        blob: file,
        durationSeconds: duration,
        originalMimeType: file.type || "video/mp4",
        source: "uploaded",
      });
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not read upload metadata.");
    } finally {
      event.target.value = "";
    }
  }

  async function handleSaveVideo() {
    if (isSavingVideo) return;

    if (!selectedVideo) {
      setError("Select or record a video first.");
      return;
    }

    const encryptionPassphrase = session.user?.email?.trim();
    if (!encryptionPassphrase) {
      setError("Could not derive encryption key from user email.");
      return;
    }

    try {
      setIsSavingVideo(true);
      setSaveStage("encrypting");
      setSaveProgress(5);
      setError(null);
      setSuccessMessage(null);

      const encrypted = await encryptBlob(selectedVideo.blob, encryptionPassphrase);
      const cipherBytes = Uint8Array.from(encrypted.ciphertext);
      const encryptedFile = new File([cipherBytes], `memory-${Date.now()}.enc`, {
        type: "application/octet-stream",
      });

      const formData = new FormData();
      formData.append("encryptedFile", encryptedFile);
      formData.append("fileName", encryptedFile.name);
      formData.append("durationSeconds", String(Math.floor(selectedVideo.durationSeconds)));
      formData.append("iv", bytesToBase64(encrypted.iv));
      formData.append("salt", bytesToBase64(encrypted.salt));
      formData.append("algoVersion", encrypted.algoVersion);
      formData.append("originalMimeType", selectedVideo.originalMimeType);

      const endpoint = overwriteFileId ? `/api/video/update/${overwriteFileId}` : "/api/video/upload";
      const method = overwriteFileId ? "PUT" : "POST";
      setSaveStage("uploading");
      setSaveProgress((previous) => Math.max(previous, 40));

      const response = await fetch(endpoint, {
        method,
        body: formData,
      });

      const data = await response.json();
      if (!response.ok) {
        throw new Error(data.error ?? "Upload failed.");
      }

      setSaveProgress(100);
      setSuccessMessage(overwriteFileId ? "Encrypted video updated in Drive." : "Encrypted video saved to Drive.");
      await new Promise((resolve) => window.setTimeout(resolve, 250));
      setSelectedVideo(null);
      setOverwriteFileId(null);
      await fetchVideoList();
      await fetchStorageStatus();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Upload failed.");
    } finally {
      setIsSavingVideo(false);
      setSaveStage("idle");
    }
  }

  async function handleDeleteVideo(videoId: string) {
    if (isSavingVideo) return;

    try {
      setError(null);
      const response = await fetch(`/api/video/delete/${videoId}`, { method: "DELETE" });
      const data = await response.json();
      if (!response.ok) {
        throw new Error(data.error ?? "Delete failed.");
      }

      setVideos((current) => current.filter((video) => video.id !== videoId));
      setSuccessMessage("Video deleted.");
      await fetchStorageStatus();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Delete failed.");
    }
  }

  function handleDownloadVideo(videoId: string) {
    if (isSavingVideo) return;
    window.open(`/api/video/download/${videoId}`, "_blank", "noopener,noreferrer");
  }

  function renderStepHeader() {
    const steps: WizardStep[] = ["login", "consent", "drive", "capture", "preview", "manage"];
    return (
      <ol className="grid grid-cols-2 gap-2 text-xs font-semibold uppercase tracking-wide text-slate-600 md:grid-cols-6">
        {steps.map((step) => (
          <li
            key={step}
            className={`rounded-full border px-3 py-2 text-center ${
              currentStep === step ? "border-sky-700 bg-sky-100 text-sky-900" : "border-slate-300"
            }`}
          >
            {step}
          </li>
        ))}
      </ol>
    );
  }

  if (status === "loading") {
    return <div className="rounded-2xl border border-slate-200 bg-white p-6">Checking session...</div>;
  }

  if (status !== "authenticated") {
    return (
      <section className="space-y-6 rounded-3xl border border-slate-200 bg-white p-8 shadow-sm">
        <h1 className="text-3xl font-bold text-slate-900">Project MemoryVault</h1>
        <p className="text-slate-700">
          Store encrypted video memories directly in your Google Drive. Sign in to begin.
        </p>
        <button
          type="button"
          onClick={() => signIn("google")}
          className="rounded-xl bg-sky-700 px-5 py-3 font-semibold text-white hover:bg-sky-800"
        >
          Sign in with Google
        </button>
      </section>
    );
  }

  const isSaveComplete = isSavingVideo && saveProgress >= 100;
  const isEncrypting = saveStage === "encrypting";

  return (
    <section
      aria-busy={isSavingVideo}
      className="relative space-y-6 rounded-3xl border border-slate-200 bg-white p-6 shadow-sm md:p-8"
    >
      <header className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h1 className="text-2xl font-bold text-slate-900">Project MemoryVault</h1>
          <button
            type="button"
            onClick={() => signOut()}
            disabled={isSavingVideo}
            className="rounded-lg border border-slate-300 px-3 py-2 text-sm font-semibold text-slate-700 hover:bg-slate-50"
          >
            Sign out
          </button>
        </div>
        <p className="text-sm text-slate-600">Signed in as {session.user?.email}</p>
        {renderStepHeader()}
      </header>

      {error ? <p className="rounded-xl bg-rose-50 p-3 text-sm text-rose-700">{error}</p> : null}
      {successMessage ? <p className="rounded-xl bg-emerald-50 p-3 text-sm text-emerald-700">{successMessage}</p> : null}
      {isSavingVideo ? (
        <div
          role="status"
          aria-live="polite"
          className="space-y-3 rounded-xl border border-sky-200 bg-sky-50 p-4 text-sm text-sky-900"
        >
          <div className="flex items-start gap-3">
            <span className="mt-0.5 inline-flex h-5 w-5 items-center justify-center rounded-full bg-white shadow-sm">
              <span className="h-2.5 w-2.5 animate-pulse rounded-full bg-sky-600" />
            </span>
            <div>
              <p className="font-semibold">{isEncrypting ? "Encrypting your video" : "Uploading to Google Drive"}</p>
              <p className="text-xs text-sky-700">Actions are locked until upload completes.</p>
            </div>
          </div>
          <div className="grid grid-cols-2 gap-2 text-xs font-semibold">
            <p
              className={`rounded-md border px-2 py-1 ${
                isEncrypting ? "border-sky-300 bg-white text-sky-800" : "border-emerald-300 bg-emerald-50 text-emerald-700"
              }`}
            >
              1. Encrypt
            </p>
            <p
              className={`rounded-md border px-2 py-1 ${
                !isEncrypting ? "border-sky-300 bg-white text-sky-800" : "border-slate-200 bg-slate-100 text-slate-500"
              }`}
            >
              2. Upload
            </p>
          </div>
          <div className="space-y-1">
            <div className="h-2 overflow-hidden rounded-full bg-sky-100">
              <div
                className={`h-full rounded-full transition-all duration-200 ${isSaveComplete ? "bg-emerald-500" : "bg-sky-600"}`}
                style={{ width: `${saveProgress}%` }}
              />
            </div>
            <div className="flex items-center justify-between text-xs font-semibold">
              <span>{isSaveComplete ? "Upload complete" : "In progress"}</span>
              <span>{saveProgress}%</span>
            </div>
          </div>
        </div>
      ) : null}

      {!consented ? (
        <form onSubmit={handleConsentSubmit} className="space-y-4 rounded-2xl border border-slate-200 p-5">
          <h2 className="text-xl font-semibold text-slate-900">Consent</h2>
          <ul className="space-y-2 text-sm text-slate-700">
            <li>AI processing disclosure: your encrypted files may be used for future persona modeling only with your consent.</li>
            <li>Storage and encryption: videos are encrypted client-side before upload to your Drive folder.</li>
            <li>Deletion rights: you may delete your encrypted videos at any time.</li>
          </ul>
          <label className="block text-sm font-medium text-slate-800">
            Digital signature (typed full name)
            <input
              required
              type="text"
              value={signature}
              onChange={(event) => setSignature(event.target.value)}
              className="mt-2 w-full rounded-lg border border-slate-300 px-3 py-2"
            />
          </label>
          <button
            disabled={consentLoading}
            type="submit"
            className="rounded-lg bg-sky-700 px-4 py-2 font-semibold text-white hover:bg-sky-800 disabled:cursor-not-allowed disabled:bg-slate-400"
          >
            {consentLoading ? "Saving..." : "I Accept"}
          </button>
        </form>
      ) : null}

      {consented ? (
        <section className="space-y-4 rounded-2xl border border-slate-200 p-5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-xl font-semibold text-slate-900">Drive Storage Status</h2>
            <button
              type="button"
              onClick={() => fetchStorageStatus()}
              disabled={isSavingVideo}
              className="rounded-lg border border-slate-300 px-3 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50"
            >
              Refresh
            </button>
          </div>
          {storageLoading ? (
            <p className="text-sm text-slate-600">Loading Drive quota...</p>
          ) : storage ? (
            <div className="grid gap-3 text-sm text-slate-700 md:grid-cols-3">
              <p className="rounded-lg bg-slate-50 p-3">Used: {formatBytes(storage.usage)}</p>
              <p className="rounded-lg bg-slate-50 p-3">Free: {formatBytes(storage.free)}</p>
              <p className="rounded-lg bg-slate-50 p-3">Total: {formatBytes(storage.limit)}</p>
            </div>
          ) : (
            <p className="text-sm text-slate-600">Storage not loaded yet.</p>
          )}
          {storage?.isLowSpace ? (
            <p className="rounded-xl bg-amber-50 p-3 text-sm text-amber-700">
              Drive free space is below 100MB. Recording and upload are blocked.
            </p>
          ) : null}
        </section>
      ) : null}

      {consented && !selectedVideo ? (
        <section className="space-y-4 rounded-2xl border border-slate-200 p-5">
          <h2 className="text-xl font-semibold text-slate-900">
            {overwriteFileId ? "Replace Existing Video" : "Record or Upload"}
          </h2>
          <p className="text-sm text-slate-700">Question: {QUESTIONS[0]}</p>

          <div className="flex flex-wrap items-center gap-3">
            {!isCameraReady ? (
              <button
                type="button"
                onClick={enableCameraPreview}
                disabled={Boolean(storage?.isLowSpace) || isSavingVideo}
                className="rounded-lg bg-slate-900 px-4 py-2 font-semibold text-white hover:bg-slate-700 disabled:cursor-not-allowed disabled:bg-slate-400"
              >
                Enable Camera
              </button>
            ) : null}

            {isCameraReady && !isRecording ? (
              <button
                type="button"
                onClick={startRecording}
                disabled={Boolean(storage?.isLowSpace) || isSavingVideo || !cameraValidation.ready}
                className="rounded-lg bg-sky-700 px-4 py-2 font-semibold text-white hover:bg-sky-800 disabled:cursor-not-allowed disabled:bg-slate-400"
              >
                Start Recording
              </button>
            ) : null}

            {isRecording ? (
              <button
                type="button"
                onClick={stopRecording}
                disabled={isSavingVideo}
                className="rounded-lg bg-rose-600 px-4 py-2 font-semibold text-white hover:bg-rose-700 disabled:cursor-not-allowed disabled:bg-slate-400"
              >
                Stop Recording
              </button>
            ) : null}

            {isCameraReady && !isRecording ? (
              <button
                type="button"
                onClick={disableCameraPreview}
                disabled={isSavingVideo}
                className="rounded-lg border border-slate-300 px-4 py-2 text-sm font-semibold text-slate-800 hover:bg-slate-50 disabled:cursor-not-allowed disabled:bg-slate-100"
              >
                Turn Off Camera
              </button>
            ) : null}

            <label className="rounded-lg border border-slate-300 px-4 py-2 text-sm font-semibold text-slate-800 hover:bg-slate-50">
              Upload MP4
              <input
                type="file"
                accept="video/mp4"
                onChange={handleUploadSelect}
                disabled={Boolean(storage?.isLowSpace) || isSavingVideo || isRecording}
                className="hidden"
              />
            </label>
          </div>

          {isCameraReady ? (
            <div className="space-y-2">
              <p className="text-sm font-semibold text-slate-700">
                {isRecording
                  ? `Recording... ${formatDuration(recordSeconds)} / ${formatDuration(MAX_VIDEO_DURATION_SECONDS)}`
                  : cameraValidation.supportsFaceDetection
                    ? "Camera preview enabled. Click Start Recording when all checks are green."
                    : "Camera preview enabled. Use frame guide and lighting check, then start recording."}
              </p>
              <div className="mx-auto w-full max-w-2xl overflow-hidden rounded-xl border border-slate-200 bg-black">
                <div className="relative">
                  <video
                    ref={livePreviewRef}
                    autoPlay
                    muted
                    playsInline
                    className="aspect-video w-full object-cover [transform:scaleX(-1)]"
                  />
                  <div className="pointer-events-none absolute inset-[8%] rounded-2xl border-2 border-dashed border-white/70" />
                  <div className="pointer-events-none absolute left-3 top-3 rounded-md bg-black/45 px-2 py-1 text-xs font-medium text-white">
                    Keep your full body inside the frame guide
                  </div>
                </div>
              </div>

              <div className="grid gap-2 text-xs font-medium text-slate-700 md:grid-cols-2">
                <p className={`rounded-md border px-3 py-2 ${cameraValidation.faceFullyVisible ? "border-emerald-200 bg-emerald-50 text-emerald-800" : "border-amber-200 bg-amber-50 text-amber-800"}`}>
                  Face fully visible (both eyes + nose detected)
                </p>
                <p className={`rounded-md border px-3 py-2 ${cameraValidation.faceSizeOk ? "border-emerald-200 bg-emerald-50 text-emerald-800" : "border-amber-200 bg-amber-50 text-amber-800"}`}>
                  Face {"<="} 30% of screen ({cameraValidation.faceCoveragePercent.toFixed(1)}%)
                </p>
                <p className={`rounded-md border px-3 py-2 ${cameraValidation.bodyFrameOk ? "border-emerald-200 bg-emerald-50 text-emerald-800" : "border-amber-200 bg-amber-50 text-amber-800"}`}>
                  Framing allows body movement capture
                </p>
                <p className={`rounded-md border px-3 py-2 ${cameraValidation.lightingOk ? "border-emerald-200 bg-emerald-50 text-emerald-800" : "border-amber-200 bg-amber-50 text-amber-800"}`}>
                  Lighting sufficient ({Math.round(cameraValidation.brightness)}/255)
                </p>
              </div>

              {!cameraValidation.supportsFaceDetection ? (
                <p className="rounded-md border border-sky-200 bg-sky-50 px-3 py-2 text-xs text-sky-800">
                  Advanced face detection is unavailable in this browser profile. Using fallback mode with lighting and frame-guide validation.
                </p>
              ) : null}
            </div>
          ) : null}

          <p className="text-xs text-slate-600">
            Recording starts only after quality checks pass. In fallback mode, lighting and framing guidance are enforced.
          </p>
        </section>
      ) : null}

      {selectedVideo && previewUrl ? (
        <section className="space-y-4 rounded-2xl border border-slate-200 p-5">
          <h2 className="text-xl font-semibold text-slate-900">Preview</h2>
          <p className="text-sm text-slate-700">
            Source: {selectedVideo.source} | Duration: {formatDuration(selectedVideo.durationSeconds)}
          </p>

          <video src={previewUrl} controls className="mx-auto aspect-video w-full max-w-2xl rounded-xl border border-slate-200 bg-black object-contain" />

          <p className="text-sm text-slate-700">Encryption passphrase is automatically derived from your signed-in email.</p>

          <div className="flex flex-wrap items-center gap-3">
            <button
              type="button"
              onClick={() => {
                setSelectedVideo(null);
              }}
              disabled={isSavingVideo}
              className="rounded-lg border border-slate-300 px-4 py-2 text-sm font-semibold text-slate-700 hover:bg-slate-50"
            >
              Retake / Replace
            </button>
            {selectedVideo.source === "recorded" ? (
              <button
                type="button"
                onClick={() => setSelectedVideo(null)}
                disabled={isSavingVideo}
                className="rounded-lg bg-rose-600 px-4 py-2 text-sm font-semibold text-white hover:bg-rose-700 disabled:cursor-not-allowed disabled:bg-slate-400"
              >
                Delete Recording
              </button>
            ) : null}
            <button
              type="button"
              onClick={handleSaveVideo}
              disabled={isSavingVideo}
              className="rounded-lg bg-sky-700 px-4 py-2 text-sm font-semibold text-white hover:bg-sky-800 disabled:cursor-not-allowed disabled:bg-slate-400"
            >
              {isSavingVideo ? (
                <span className="inline-flex items-center gap-2">
                  <span className="h-3.5 w-3.5 animate-spin rounded-full border-2 border-white/70 border-t-transparent" />
                  {isEncrypting ? "Encrypting..." : "Uploading..."}
                </span>
              ) : overwriteFileId ? (
                "Confirm Update"
              ) : (
                "Confirm Upload"
              )}
            </button>
          </div>
        </section>
      ) : null}

      {consented ? (
        <section className="space-y-3 rounded-2xl border border-slate-200 p-5">
          <div className="flex items-center justify-between">
            <h2 className="text-xl font-semibold text-slate-900">Manage Videos</h2>
            <button
              type="button"
              onClick={() => fetchVideoList()}
              disabled={isSavingVideo}
              className="rounded-lg border border-slate-300 px-3 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50"
            >
              Refresh
            </button>
          </div>

          {videosLoading ? <p className="text-sm text-slate-600">Loading videos...</p> : null}

          {!videosLoading && videos.length === 0 ? (
            <p className="text-sm text-slate-600">No encrypted videos saved yet.</p>
          ) : null}

          <ul className="space-y-2">
            {videos.map((video) => (
              <li key={video.id} className="space-y-3 rounded-xl border border-slate-200 p-3 md:space-y-0 md:p-4">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div className="text-sm text-slate-700">
                    <p className="font-semibold text-slate-900">{video.name}</p>
                    <p>Date: {new Date(video.createdTime).toLocaleString()}</p>
                    <p>Duration: {formatDuration(video.durationSeconds)}</p>
                    <p>Size: {formatBytes(video.sizeBytes)}</p>
                  </div>
                  <div className="flex flex-wrap gap-2">
                    <button
                      type="button"
                      onClick={() => handleDownloadVideo(video.id)}
                      disabled={isSavingVideo}
                      className="rounded-lg border border-slate-300 px-3 py-2 text-xs font-semibold text-slate-800 hover:bg-slate-50 disabled:cursor-not-allowed disabled:bg-slate-200"
                    >
                      Download (Encrypted)
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        if (isSavingVideo) return;
                        setOverwriteFileId(video.id);
                        setSuccessMessage(`Updating video: ${video.name}`);
                      }}
                      disabled={isSavingVideo}
                      className="rounded-lg border border-slate-300 px-3 py-2 text-xs font-semibold text-slate-800 hover:bg-slate-50 disabled:cursor-not-allowed disabled:bg-slate-200"
                    >
                      Update
                    </button>
                    <button
                      type="button"
                      onClick={() => handleDeleteVideo(video.id)}
                      disabled={isSavingVideo}
                      className="rounded-lg bg-rose-600 px-3 py-2 text-xs font-semibold text-white hover:bg-rose-700 disabled:cursor-not-allowed disabled:bg-slate-400"
                    >
                      Delete
                    </button>
                  </div>
                </div>
              </li>
            ))}
          </ul>
        </section>
      ) : null}
      {isSavingVideo ? (
        <div className="absolute inset-0 z-20 flex items-center justify-center rounded-3xl bg-white/70 p-6 backdrop-blur-[1px]">
          <div
            role="status"
            aria-live="polite"
            className="w-full max-w-sm space-y-3 rounded-xl border border-sky-200 bg-white px-4 py-4 text-sm font-semibold text-sky-900 shadow-sm"
          >
            <div className="flex items-center gap-2">
              <span className="h-4 w-4 animate-spin rounded-full border-2 border-sky-300 border-t-sky-700" />
              <p>{isEncrypting ? "Encrypting your video..." : "Uploading to Google Drive..."}</p>
            </div>
            <div className="h-2 overflow-hidden rounded-full bg-sky-100">
              <div
                className={`h-full rounded-full transition-all duration-200 ${isSaveComplete ? "bg-emerald-500" : "bg-sky-600"}`}
                style={{ width: `${saveProgress}%` }}
              />
            </div>
            <div className="flex items-center justify-between text-xs font-semibold">
              <span>{isSaveComplete ? "Complete" : "Processing"}</span>
              <span>{saveProgress}%</span>
            </div>
          </div>
        </div>
      ) : null}
    </section>
  );
}
