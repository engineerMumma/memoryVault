import { Readable } from "node:stream";
import { google } from "googleapis";
import { APP_MEMORIES_FOLDER, APP_ROOT_FOLDER } from "@/lib/constants";
import { parseStorageQuota } from "@/lib/storage";

export type VideoItem = {
  id: string;
  name: string;
  createdTime: string;
  durationSeconds: number;
  sizeBytes: number;
  appProperties: Record<string, string>;
};

type UploadOptions = {
  accessToken: string;
  folderId: string;
  fileName: string;
  data: Uint8Array;
  appProperties: Record<string, string>;
};

type UpdateOptions = {
  accessToken: string;
  fileId: string;
  fileName: string;
  data: Uint8Array;
  appProperties: Record<string, string>;
};

function getDriveClient(accessToken: string) {
  const oauth2Client = new google.auth.OAuth2();
  oauth2Client.setCredentials({ access_token: accessToken });
  return google.drive({ version: "v3", auth: oauth2Client });
}

async function findFolderByName(accessToken: string, name: string, parentId?: string): Promise<string | null> {
  const drive = getDriveClient(accessToken);
  const parentQuery = parentId ? `'${parentId}' in parents and` : "";
  const response = await drive.files.list({
    q: `${parentQuery} trashed = false and mimeType = 'application/vnd.google-apps.folder' and name = '${name.replace(/'/g, "\\'")}'`,
    fields: "files(id,name)",
    pageSize: 1,
    spaces: "drive",
  });

  return response.data.files?.[0]?.id ?? null;
}

async function createFolder(accessToken: string, name: string, parentId?: string): Promise<string> {
  const drive = getDriveClient(accessToken);
  const response = await drive.files.create({
    requestBody: {
      name,
      mimeType: "application/vnd.google-apps.folder",
      parents: parentId ? [parentId] : undefined,
    },
    fields: "id",
  });

  if (!response.data.id) {
    throw new Error(`Failed to create folder: ${name}`);
  }

  return response.data.id;
}

export async function ensureAppFolder(accessToken: string): Promise<string> {
  let rootId = await findFolderByName(accessToken, APP_ROOT_FOLDER);
  if (!rootId) {
    rootId = await createFolder(accessToken, APP_ROOT_FOLDER);
  }

  let memoriesId = await findFolderByName(accessToken, APP_MEMORIES_FOLDER, rootId);
  if (!memoriesId) {
    memoriesId = await createFolder(accessToken, APP_MEMORIES_FOLDER, rootId);
  }

  return memoriesId;
}

export async function getStorageQuota(accessToken: string) {
  const drive = getDriveClient(accessToken);
  const response = await drive.about.get({ fields: "storageQuota" });
  return parseStorageQuota(response.data.storageQuota ?? {});
}

export async function uploadEncryptedVideo(options: UploadOptions): Promise<string> {
  const drive = getDriveClient(options.accessToken);
  const response = await drive.files.create({
    requestBody: {
      name: options.fileName,
      parents: [options.folderId],
      appProperties: options.appProperties,
      mimeType: "application/octet-stream",
    },
    media: {
      mimeType: "application/octet-stream",
      body: Readable.from(options.data),
    },
    fields: "id",
  });

  if (!response.data.id) {
    throw new Error("Drive upload did not return a file id.");
  }

  return response.data.id;
}

export async function updateEncryptedVideo(options: UpdateOptions): Promise<void> {
  const drive = getDriveClient(options.accessToken);
  await drive.files.update({
    fileId: options.fileId,
    requestBody: {
      name: options.fileName,
      appProperties: options.appProperties,
      mimeType: "application/octet-stream",
    },
    media: {
      mimeType: "application/octet-stream",
      body: Readable.from(options.data),
    },
  });
}

export async function listEncryptedVideos(accessToken: string, folderId: string): Promise<VideoItem[]> {
  const drive = getDriveClient(accessToken);
  const response = await drive.files.list({
    q: `'${folderId}' in parents and trashed = false`,
    fields: "files(id,name,createdTime,size,appProperties)",
    orderBy: "createdTime desc",
    spaces: "drive",
    pageSize: 100,
  });

  return (response.data.files ?? []).flatMap((file) => {
    if (!file.id || !file.name || !file.createdTime) {
      return [];
    }

    return [
      {
        id: file.id,
        name: file.name,
        createdTime: file.createdTime,
        sizeBytes: Number(file.size ?? 0),
        durationSeconds: Number(file.appProperties?.durationSeconds ?? 0),
        appProperties: (file.appProperties as Record<string, string>) ?? {},
      },
    ];
  });
}

export async function deleteDriveFile(accessToken: string, fileId: string): Promise<void> {
  const drive = getDriveClient(accessToken);
  await drive.files.delete({ fileId });
}

export async function downloadDriveFile(accessToken: string, fileId: string): Promise<Buffer> {
  const drive = getDriveClient(accessToken);
  const response = await drive.files.get(
    {
      fileId,
      alt: "media",
    },
    {
      responseType: "arraybuffer",
    },
  );

  return Buffer.from(response.data as ArrayBuffer);
}
