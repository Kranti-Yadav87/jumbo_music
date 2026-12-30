const { createSupabaseContext } = require('@supabase/server');

const tables = {
  favorite: { name: 'user_favorites', key: 'song_id' },
  playlist: { name: 'user_playlists', key: 'playlist_id' },
  history: { name: 'user_history', key: 'song_id' },
};

function respond(res, status, body, origin) {
  const allowedOrigins = new Set([
    'https://jumbo-music-ff58c.web.app',
    'https://jumbo-music-ff58c.firebaseapp.com',
    ...(process.env.SUPABASE_SYNC_ALLOWED_ORIGINS || '')
      .split(',')
      .map((value) => value.trim())
      .filter(Boolean),
  ]);
  if (origin && allowedOrigins.has(origin)) {
    res.setHeader('Access-Control-Allow-Origin', origin);
    res.setHeader('Vary', 'Origin');
  }
  res.setHeader('Access-Control-Allow-Headers', 'Authorization, Content-Type');
  res.setHeader('Access-Control-Allow-Methods', 'POST, OPTIONS');
  return res.status(status).json(body);
}

module.exports = async function handler(req, res) {
  const origin = req.headers.origin;
  if (req.method === 'OPTIONS') return respond(res, 200, {}, origin);
  if (req.method !== 'POST') {
    return respond(res, 405, { error: 'Method not allowed' }, origin);
  }

  const projectId = process.env.FIREBASE_PROJECT_ID;
  const jwksUrl = process.env.FIREBASE_JWKS_URL;
  if (!projectId || !jwksUrl) {
    return respond(res, 503, { error: 'Firebase token verification is not configured' }, origin);
  }

  const requestUrl = new URL(
    req.url,
    `https://${req.headers.host || 'localhost'}`
  );
  const headers = new Headers();
  for (const [name, value] of Object.entries(req.headers)) {
    if (typeof value === 'string') headers.set(name, value);
  }

  let body;
  try {
    body = typeof req.body === 'string' ? JSON.parse(req.body) : req.body || {};
  } catch {
    return respond(res, 400, { error: 'Invalid request body' }, origin);
  }
  if (!body || typeof body !== 'object' || Array.isArray(body)) {
    return respond(res, 400, { error: 'Invalid request body' }, origin);
  }
  if (Buffer.byteLength(JSON.stringify(body)) > 250_000) {
    return respond(res, 413, { error: 'Sync item is too large' }, origin);
  }

  const request = new Request(requestUrl, {
    method: 'POST',
    headers,
    body: JSON.stringify(body),
  });

  const { data: context, error } = await createSupabaseContext(request, {
    auth: 'user',
    issuer: `https://securetoken.google.com/${projectId}`,
    audience: projectId,
    env: { jwks: new URL(jwksUrl) },
  });
  if (error || !context?.userClaims?.id) {
    return respond(
      res,
      error?.status || 401,
      { error: 'Authentication required' },
      origin
    );
  }

  const userId = context.userClaims.id;
  const supabase = context.supabase;
  let result;

  if (body.action === 'profile') {
    const profile = body.profile;
    if (!profile || typeof profile !== 'object' || Array.isArray(profile)) {
      return respond(res, 400, { error: 'Invalid profile' }, origin);
    }

    result = await supabase.from('user_profiles').upsert({
      user_id: userId,
      email: String(profile.email || '').slice(0, 320),
      display_name: String(profile.display_name || '').slice(0, 120),
      bio: String(profile.bio || '').slice(0, 1000),
      avatar_url: String(profile.avatar_url || '').slice(0, 2048),
      updated_at: new Date().toISOString(),
    });
  } else if (body.action === 'delete_user_data') {
    for (const table of [
      'user_profiles',
      'user_favorites',
      'user_playlists',
      'user_history',
    ]) {
      const { error: deleteError } = await supabase
        .from(table)
        .delete()
        .eq('user_id', userId);
      if (deleteError) {
        return respond(res, 502, { error: 'Supabase sync failed' }, origin);
      }
    }
    return respond(res, 200, { ok: true }, origin);
  } else if (body.action === 'items') {
    const table = tables[body.kind];
    if (!table || !Array.isArray(body.items) || body.items.length > 25) {
      return respond(res, 400, { error: 'Invalid sync batch' }, origin);
    }
    const rows = [];
    for (const item of body.items) {
      const itemId = item && typeof item.id === 'string' ? item.id.trim() : '';
      if (
        !item ||
        typeof item !== 'object' ||
        Array.isArray(item) ||
        !itemId ||
        itemId.length > 200
      ) {
        return respond(res, 400, { error: 'Invalid sync item' }, origin);
      }
      rows.push({
        user_id: userId,
        [table.key]: itemId,
        payload: item,
        ...(body.kind === 'history'
          ? { played_at: new Date().toISOString() }
          : { updated_at: new Date().toISOString() }),
      });
    }
    if (rows.length > 0) {
      result = await supabase.from(table.name).upsert(rows);
    }
  } else {
    if (body.action !== 'item') {
      return respond(res, 400, { error: 'Invalid sync action' }, origin);
    }
    const table = tables[body.kind];
    if (!table || !['upsert', 'delete'].includes(body.operation)) {
      return respond(res, 400, { error: 'Invalid sync operation' }, origin);
    }
    const item = body.item;
    if (!item || typeof item !== 'object' || Array.isArray(item)) {
      return respond(res, 400, { error: 'Invalid sync item' }, origin);
    }
    const itemId = item && typeof item.id === 'string' ? item.id.trim() : '';
    if (!itemId || itemId.length > 200) {
      return respond(res, 400, { error: 'Invalid item id' }, origin);
    }

    if (body.operation === 'delete') {
      result = await supabase
        .from(table.name)
        .delete()
        .eq('user_id', userId)
        .eq(table.key, itemId);
    } else {
      result = await supabase.from(table.name).upsert({
        user_id: userId,
        [table.key]: itemId,
        payload: item,
        ...(body.kind === 'history'
          ? { played_at: new Date().toISOString() }
          : {}),
        ...(body.kind !== 'history'
          ? { updated_at: new Date().toISOString() }
          : {}),
      });
    }
  }

  if (result?.error) {
    console.error('Supabase user sync failed:', result.error.message);
    return respond(res, 502, { error: 'Supabase sync failed' }, origin);
  }
  return respond(res, 200, { ok: true }, origin);
};
