require('dotenv').config();
const express = require('express');
const cors = require('cors');
const multer = require('multer');
const fs = require('fs');
const path = require('path');

const { getAccounts, upsertBatchAccounts, deleteAccount } = require('./accountsManager');
const { fetchFacebookProfile, publishFacebookMediaFile } = require('./facebookPublisher');

const app = express();
const PORT = process.env.PORT || 3000;
const DEFAULT_API_VERSION = process.env.FB_API_VERSION || 'v21.0';

const uploadDir = path.join(__dirname, 'uploads');
fs.mkdirSync(uploadDir, { recursive: true });

const storage = multer.diskStorage({
  destination: (_req, _file, cb) => cb(null, uploadDir),
  filename: (_req, file, cb) => {
    const safeName = `${Date.now()}-${file.originalname.replace(/[^a-zA-Z0-9._-]/g, '_')}`;
    cb(null, safeName);
  }
});

const upload = multer({
  storage,
  limits: { fileSize: 200 * 1024 * 1024 },
  fileFilter: (_req, file, cb) => {
    if (file.mimetype.startsWith('video/') || file.mimetype.startsWith('image/')) {
      return cb(null, true);
    }
    cb(new Error('Sirf video ya image file upload ki ja sakti hai.'));
  }
});

app.use(cors());
app.use(express.json({ limit: '2mb' }));
app.use('/uploads', express.static(uploadDir));

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

app.get('/', (_req, res) => {
  res.sendFile(path.join(__dirname, 'publisher.html'));
});

// Load saved 20-slot accounts
app.get('/api/accounts', (_req, res) => {
  res.json(getAccounts());
});

// Save / merge batch accounts safely (empty slots won't wipe saved ones)
app.post('/api/accounts/batch', (req, res) => {
  const { accounts } = req.body || {};
  if (!Array.isArray(accounts)) {
    return res.status(400).json({ error: 'accounts array zaroori hai.' });
  }
  try {
    const saved = upsertBatchAccounts(accounts);
    return res.json({ success: true, total: saved.length, accounts: saved });
  } catch (err) {
    return res.status(500).json({ error: err.message || 'Failed to save accounts' });
  }
});

// Delete one account by id
app.delete('/api/accounts/:id', (req, res) => {
  const ok = deleteAccount(req.params.id);
  if (!ok) return res.status(404).json({ error: 'Account nahi mila.' });
  return res.json({ success: true });
});

// Fetch page name & profile photo
app.post('/api/facebook/profile', async (req, res) => {
  try {
    const { pageId, accessToken, apiVersion = DEFAULT_API_VERSION } = req.body || {};
    if (!pageId || !accessToken) {
      return res.status(400).json({ error: 'pageId aur accessToken zaroori hain.' });
    }
    const profile = await fetchFacebookProfile({ pageId, accessToken, apiVersion });
    return res.json(profile);
  } catch (err) {
    return res.status(400).json({ error: err.message || 'Profile fetch failed' });
  }
});

// Sequential upload to selected accounts (REELS / PHOTO)
app.post('/api/facebook/video', upload.single('video'), async (req, res) => {
  const uploadedFile = req.file;
  if (!uploadedFile) {
    return res.status(400).json({ error: 'Media file zaroori hai.' });
  }

  let selectedIds = [];
  try {
    selectedIds = JSON.parse(req.body.accountIds || '[]');
  } catch {
    selectedIds = [];
  }

  const postType = String(req.body.postType || 'REELS').toUpperCase() === 'PHOTO' ? 'PHOTO' : 'REELS';
  const title = String(req.body.title || '').trim();
  const description = String(req.body.description || '').trim();
  const delaySec = Math.min(Math.max(Number(req.body.delaySec || 4), 0), 60);

  const allAccounts = getAccounts();
  const targets = allAccounts.filter((a) => selectedIds.includes(a.id));

  if (!targets.length) {
    fs.unlink(uploadedFile.path, () => {});
    return res.status(400).json({ error: 'Kam se kam ek saved Facebook account slot chunein.' });
  }

  const results = [];
  try {
    for (let i = 0; i < targets.length; i++) {
      const acc = targets[i];
      try {
        const out = await publishFacebookMediaFile(uploadedFile.path, {
          pageId: acc.pageId,
          accessToken: acc.accessToken,
          postType,
          title,
          description,
          apiVersion: DEFAULT_API_VERSION
        });
        results.push({
          id: acc.id,
          slot: acc.slot,
          name: acc.name,
          pageId: acc.pageId,
          ok: true,
          ...out
        });
      } catch (err) {
        results.push({
          id: acc.id,
          slot: acc.slot,
          name: acc.name,
          pageId: acc.pageId,
          ok: false,
          error: err.message
        });
      }

      if (i < targets.length - 1 && delaySec > 0) {
        await sleep(delaySec * 1000);
      }
    }

    return res.json({ success: true, postType, total: targets.length, results });
  } finally {
    fs.unlink(uploadedFile.path, () => {});
  }
});

app.listen(PORT, () => {
  console.log(`Server running at http://localhost:${PORT}`);
});
