import { MAX_VIDEO_DURATION_SECONDS } from "@/lib/constants";

export function isMp4File(file: File): boolean {
  if (file.type === "video/mp4") return true;
  return file.name.toLowerCase().endsWith(".mp4");
}

export function isWithinDurationLimit(durationSeconds: number): boolean {
  return durationSeconds > 0 && durationSeconds <= MAX_VIDEO_DURATION_SECONDS;
}

export function formatDuration(durationSeconds: number): string {
  const total = Math.max(0, Math.floor(durationSeconds));
  const minutes = Math.floor(total / 60)
    .toString()
    .padStart(2, "0");
  const seconds = (total % 60).toString().padStart(2, "0");
  return `${minutes}:${seconds}`;
}

export async function getVideoDuration(fileOrBlob: Blob): Promise<number> {
  return new Promise((resolve, reject) => {
    const video = document.createElement("video");
    const url = URL.createObjectURL(fileOrBlob);
    video.preload = "metadata";

    video.onloadedmetadata = () => {
      URL.revokeObjectURL(url);
      resolve(video.duration);
    };

    video.onerror = () => {
      URL.revokeObjectURL(url);
      reject(new Error("Failed to read video metadata."));
    };

    video.src = url;
  });
}
