const fs = require('fs');
const path = require('path');

const ACCOUNTS_FILE = path.join(__dirname, 'accounts.json');
const BACKUP_FILE = path.join(__dirname, 'accounts.bak.json');
const TMP_FILE = path.join(__dirname, 'accounts.tmp.json');

function ensureFile() {
  if (!fs.existsSync(ACCOUNTS_FILE)) {
    fs.writeFileSync(ACCOUNTS_FILE, '[]', 'utf8');
  }
}

function parseArraySafe(filePath) {
  const raw = fs.readFileSync(filePath, 'utf8');
  const parsed = JSON.parse(raw || '[]');
  return Array.isArray(parsed) ? parsed : [];
}

function getAccounts() {
  ensureFile();
  try {
    return parseArraySafe(ACCOUNTS_FILE);
  } catch (_) {
    if (fs.existsSync(BACKUP_FILE)) {
      try {
        return parseArraySafe(BACKUP_FILE);
      } catch (_) {
        return [];
      }
    }
    return [];
  }
}

function saveAccountsSafe(list) {
  const clean = list
    .filter((a) => a && a.pageId && a.accessToken)
    .map((a, idx) => {
      const slot = Number(a.slot) || idx + 1;
      return {
        id: a.id || `fb_slot_${slot}`,
        slot,
        name: String(a.name || `Page ${slot}`).trim(),
        pageId: String(a.pageId).trim(),
        accessToken: String(a.accessToken).trim(),
        pictureUrl: String(a.pictureUrl || '').trim()
      };
    });

  const serialized = JSON.stringify(clean, null, 2);

  if (fs.existsSync(ACCOUNTS_FILE)) {
    fs.copyFileSync(ACCOUNTS_FILE, BACKUP_FILE);
  }

  fs.writeFileSync(TMP_FILE, serialized, 'utf8');
  fs.renameSync(TMP_FILE, ACCOUNTS_FILE);
  return clean;
}

function upsertBatchAccounts(rows) {
  const existing = getAccounts();
  const bySlot = new Map(existing.map((a) => [Number(a.slot), a]));

  for (const row of rows) {
    const slot = Number(row.slot);
    if (!slot || slot < 1 || slot > 20) continue;

    const pageId = String(row.pageId || '').trim();
    const accessToken = String(row.accessToken || '').trim();
    const name = String(row.name || `Page ${slot}`).trim();
    const pictureUrl = String(row.pictureUrl || '').trim();

    if (!pageId && !accessToken) continue;

    if (pageId && accessToken) {
      const prev = bySlot.get(slot);
      bySlot.set(slot, {
        id: prev?.id || `fb_slot_${slot}`,
        slot,
        name,
        pageId,
        accessToken,
        pictureUrl: pictureUrl || prev?.pictureUrl || ''
      });
    }
  }

  const merged = Array.from(bySlot.values()).sort((a, b) => a.slot - b.slot);
  return saveAccountsSafe(merged);
}

function deleteAccount(id) {
  const current = getAccounts();
  const next = current.filter((a) => a.id !== id);
  saveAccountsSafe(next);
  return next.length !== current.length;
}

module.exports = {
  getAccounts,
  upsertBatchAccounts,
  deleteAccount
};
