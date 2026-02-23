export type StoredVideo = {
  id: string;
  name: string;
  createdTime: string;
  durationSeconds: number;
  sizeBytes: number;
  appProperties: Record<string, string>;
};

export type StorageResponse = {
  limit: number;
  usage: number;
  usageInDrive: number;
  free: number;
  isLowSpace: boolean;
};
