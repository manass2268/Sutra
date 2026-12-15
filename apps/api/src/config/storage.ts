import {
  S3Client,
  PutObjectCommand,
  GetObjectCommand,
  DeleteObjectCommand,
} from '@aws-sdk/client-s3';
import { getSignedUrl } from '@aws-sdk/s3-request-presigner';
import dotenv from 'dotenv';

dotenv.config();

export const S3_BUCKET = process.env.S3_BUCKET_NAME || 'sutraa-media';
const S3_ENDPOINT = process.env.AWS_ENDPOINT_URL_S3;
const S3_REGION = process.env.AWS_REGION || 'ap-southeast-1';

if (!S3_ENDPOINT || !process.env.AWS_ACCESS_KEY_ID || !process.env.AWS_SECRET_ACCESS_KEY) {
  console.warn('[Neon Storage] Missing S3 credentials in environment variables.');
}

export const s3Client = new S3Client({
  region: S3_REGION,
  endpoint: S3_ENDPOINT,
  forcePathStyle: true,
  credentials: {
    accessKeyId: process.env.AWS_ACCESS_KEY_ID || '',
    secretAccessKey: process.env.AWS_SECRET_ACCESS_KEY || '',
  },
});

export async function createPresignedUploadUrl(
  objectKey: string,
  contentType: string,
  expiresInSeconds = 300
): Promise<{ uploadUrl: string; objectKey: string; fileUrl: string }> {
  const command = new PutObjectCommand({
    Bucket: S3_BUCKET,
    Key: objectKey,
    ContentType: contentType,
  });

  const uploadUrl = await getSignedUrl(s3Client, command, {
    expiresIn: expiresInSeconds,
  });

  const cleanEndpoint = (S3_ENDPOINT || '').replace(/\/$/, '');
  const fileUrl = `${cleanEndpoint}/${S3_BUCKET}/${objectKey}`;

  return { uploadUrl, objectKey, fileUrl };
}

export async function createPresignedReadUrl(
  objectKey: string,
  expiresInSeconds = 3600
): Promise<string> {
  const command = new GetObjectCommand({
    Bucket: S3_BUCKET,
    Key: objectKey,
  });
  return getSignedUrl(s3Client, command, { expiresIn: expiresInSeconds });
}

export async function deleteStorageObject(objectKey: string): Promise<void> {
  await s3Client.send(
    new DeleteObjectCommand({
      Bucket: S3_BUCKET,
      Key: objectKey,
    })
  );
}