import express from 'express';
import cors from 'cors';
import dotenv from 'dotenv';
//import chatRoutes from './routes/chatRoutes';
//import adminRoutes from './routes/adminRoutes';
import mediaRoutes from './routes/mediaRoutes';

dotenv.config();

const app = express();

export const allowedOrigins = (
  process.env.CLIENT_ORIGIN || 'http://localhost:5173,https://sutraa-web.vercel.app'
)
  .split(',')
  .map((o) => o.trim())
  .filter(Boolean);

app.use(
  cors({
    origin: allowedOrigins,
    credentials: true,
  })
);

app.use(express.json({ limit: '10mb' }));

app.get('/health', (_req, res) => {
  res.json({ status: 'ok', service: 'sutraa-api', timestamp: new Date().toISOString() });
});

//app.use('/api', chatRoutes);
app.use('/api/media', mediaRoutes);
//app.use('/api/admin', adminRoutes);

export default app;