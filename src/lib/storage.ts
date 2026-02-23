import { DRIVE_LOW_SPACE_THRESHOLD_BYTES } from "@/lib/constants";

export type StorageQuota = {
  limit: number;
  usage: number;
  usageInDrive: number;
  free: number;
};

export function isDriveSpaceLow(freeBytes: number): boolean {
  return freeBytes < DRIVE_LOW_SPACE_THRESHOLD_BYTES;
}

export function parseStorageQuota(quota: {
  limit?: string | null;
  usage?: string | null;
  usageInDrive?: string | null;
}): StorageQuota {
  const limit = Number(quota.limit ?? 0);
  const usage = Number(quota.usage ?? 0);
  const usageInDrive = Number(quota.usageInDrive ?? 0);
  const free = Math.max(0, limit - usage);

  return { limit, usage, usageInDrive, free };
}

export function formatBytes(bytes: number): string {
  if (bytes <= 0) return "0 B";
  const units = ["B", "KB", "MB", "GB", "TB"];
  const power = Math.min(Math.floor(Math.log(bytes) / Math.log(1024)), units.length - 1);
  const value = bytes / 1024 ** power;
  return `${value.toFixed(power === 0 ? 0 : 2)} ${units[power]}`;
}
