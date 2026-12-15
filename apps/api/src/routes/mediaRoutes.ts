import { Router } from 'express';
import crypto from 'crypto';
import { verifyFirebaseToken } from '../middleware/auth';
import { createPresignedUploadUrl, createPresignedReadUrl } from '../config/storage';

const router = Router();
router.use(verifyFirebaseToken);

// POST /api/media/presign-upload
router.post('/presign-upload', async (req, res) => {
  try {
    const uid = req.user!.uid;
    const { fileName, contentType, folder = 'chat-attachments' } = req.body;

    if (!fileName || !contentType) {
      res.status(400).json({ error: 'fileName and contentType are required' });
      return;
    }

    const safeName = String(fileName).replace(/[^a-zA-Z0-9._-]/g, '_');
    const safeFolder = ['avatars', 'chat-attachments'].includes(folder)
      ? folder
      : 'chat-attachments';
    const uniqueId = crypto.randomBytes(8).toString('hex');
    const objectKey = `${safeFolder}/${uid}/${Date.now()}_${uniqueId}_${safeName}`;

    const signed = await createPresignedUploadUrl(objectKey, String(contentType), 300);
    res.json(signed);
  } catch (err) {
    console.error('Presign upload error:', err);
    res.status(500).json({ error: 'Failed to generate upload URL' });
  }
});

// GET /api/media/signed-url?key=...
router.get('/signed-url', async (req, res) => {
  try {
    const objectKey = String(req.query.key || '').trim();
    if (!objectKey) {
      res.status(400).json({ error: 'key query parameter is required' });
      return;
    }
    const url = await createPresignedReadUrl(objectKey, 3600);
    res.json({ url });
  } catch (err) {
    console.error('Signed read URL error:', err);
    res.status(500).json({ error: 'Failed to generate download URL' });
  }
});

export default router;