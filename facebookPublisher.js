const fs = require('fs');
const FormData = require('form-data');

async function fetchFacebookProfile({ pageId, accessToken, apiVersion = 'v21.0' }) {
  const url =
    `https://graph.facebook.com/${encodeURIComponent(apiVersion)}/${encodeURIComponent(pageId)}` +
    `?fields=name,picture.type(large)&access_token=${encodeURIComponent(accessToken)}`;

  const res = await fetch(url);
  const data = await res.json();

  if (!res.ok || data.error) {
    throw new Error(data.error?.message || 'Failed to fetch Facebook profile');
  }

  return {
    id: data.id,
    name: data.name || `Page ${pageId}`,
    pictureUrl: data.picture?.data?.url || ''
  };
}

async function publishFacebookMediaFile(
  filePath,
  { pageId, accessToken, postType = 'REELS', title = '', description = '', apiVersion = 'v21.0' }
) {
  if (!pageId || !accessToken) {
    throw new Error('pageId aur accessToken zaroori hain.');
  }

  const isPhoto = String(postType).toUpperCase() === 'PHOTO';
  const baseHost = isPhoto ? 'https://graph.facebook.com' : 'https://graph-video.facebook.com';
  const edge = isPhoto ? 'photos' : 'videos';
  const endpoint = `${baseHost}/${encodeURIComponent(apiVersion)}/${encodeURIComponent(pageId)}/${edge}`;

  const form = new FormData();
  form.append('access_token', accessToken);
  form.append('source', fs.createReadStream(filePath));

  if (isPhoto) {
    if (description) form.append('caption', description);
  } else {
    if (title) form.append('title', title);
    if (description) form.append('description', description);
  }

  const res = await fetch(endpoint, {
    method: 'POST',
    body: form,
    headers: form.getHeaders()
  });

  const data = await res.json();
  if (!res.ok || data.error || !data.id) {
    throw new Error(data.error?.message || 'Facebook upload failed');
  }

  return isPhoto
    ? { photoId: data.id, postId: data.post_id || null }
    : { videoId: data.id };
}

module.exports = {
  fetchFacebookProfile,
  publishFacebookMediaFile
};
