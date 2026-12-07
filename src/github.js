// Push a project to a GitHub repository and pull it back, using the GitHub REST API from the browser.
// The access token stays in this browser (localStorage) and is only sent to api.github.com.
const API = 'https://api.github.com';

async function gh(token, method, path, body) {
  const res = await fetch(`${API}${path}`, {
    method,
    headers: { Authorization: `Bearer ${token}`, Accept: 'application/vnd.github+json', 'X-GitHub-Api-Version': '2022-11-28', ...(body ? { 'Content-Type': 'application/json' } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  });
  if (res.status === 204) return null;
  const j = await res.json().catch(() => ({}));
  if (!res.ok) {
    const e = new Error(ghMessage(res.status, j.message));
    e.status = res.status;
    throw e;
  }
  return j;
}
function ghMessage(status, msg = '') {
  if (status === 401) return 'GitHub rejected the token (expired or mistyped).';
  if (status === 403 && /rate limit/i.test(msg)) return 'GitHub rate limit reached. Try again in an hour.';
  if (status === 403 || (status === 404 && /Not Found/.test(msg))) return 'GitHub: repository not found, or the token has no access to it. The token needs "Contents: Read and write" for this repository.';
  return `GitHub: ${msg || status}`;
}

const b64 = (bytes) => {
  let s = '';
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(s);
};
const unb64 = (s) => Uint8Array.from(atob(s.replace(/\s/g, '')), (c) => c.charCodeAt(0));
async function gitBlobSha(bytes) {
  const head = new TextEncoder().encode(`blob ${bytes.length}\0`);
  const all = new Uint8Array(head.length + bytes.length);
  all.set(head);
  all.set(bytes, head.length);
  return [...new Uint8Array(await crypto.subtle.digest('SHA-1', all))].map((x) => x.toString(16).padStart(2, '0')).join('');
}

export function parseRepo(s) {
  const m = String(s || '').trim().replace(/\.git$/, '').match(/^(?:https?:\/\/github\.com\/)?([\w.-]+)\/([\w.-]+)\/?$/);
  return m ? `${m[1]}/${m[2]}` : null;
}

async function head(token, repo, branch) {
  try {
    const ref = await gh(token, 'GET', `/repos/${repo}/git/ref/heads/${encodeURIComponent(branch)}`);
    const commit = await gh(token, 'GET', `/repos/${repo}/git/commits/${ref.object.sha}`);
    return { sha: ref.object.sha, tree: commit.tree.sha };
  } catch (e) {
    if (e.status === 404 || e.status === 409) return null; // branch missing or empty repository
    throw e;
  }
}

// files: { path: Uint8Array }. Makes the branch match the project exactly (files removed from the project are removed from the branch).
export async function pushToGitHub({ token, repo, branch, message, files, onProgress = () => {} }) {
  await gh(token, 'GET', `/repos/${repo}`); // clear error if the repo is not reachable
  let h = await head(token, repo, branch);
  if (!h) {
    // an empty repository has no git database yet: create it with a first file
    try {
      await gh(token, 'PUT', `/repos/${repo}/contents/.textogether`, { message: 'Start TeXTogether sync', content: b64(new TextEncoder().encode('Synced from TeXTogether\n')), branch });
    } catch (e) { if (e.status !== 422) throw e; }
    h = await head(token, repo, branch);
    if (!h) throw new Error(`GitHub: branch "${branch}" not found. Create it on GitHub first, or use the default branch.`);
  }
  const existing = new Map();
  const tree = await gh(token, 'GET', `/repos/${repo}/git/trees/${h.tree}?recursive=1`);
  for (const t of tree.tree || []) if (t.type === 'blob') existing.set(t.path, t.sha);
  const entries = [];
  let changed = 0;
  const paths = Object.keys(files).sort();
  for (let i = 0; i < paths.length; i++) {
    const p = paths[i];
    const bytes = files[p];
    let sha = await gitBlobSha(bytes);
    if (existing.get(p) !== sha) {
      onProgress(`Uploading ${p} (${i + 1}/${paths.length})`);
      sha = (await gh(token, 'POST', `/repos/${repo}/git/blobs`, { content: b64(bytes), encoding: 'base64' })).sha;
      changed++;
    }
    entries.push({ path: p, mode: '100644', type: 'blob', sha });
  }
  const removed = [...existing.keys()].filter((p) => !(p in files) && p !== '.textogether').length;
  if (!changed && !removed) return { changed: 0, removed: 0, url: `https://github.com/${repo}/tree/${branch}` };
  const newTree = await gh(token, 'POST', `/repos/${repo}/git/trees`, { tree: entries });
  const commit = await gh(token, 'POST', `/repos/${repo}/git/commits`, { message, tree: newTree.sha, parents: [h.sha] });
  await gh(token, 'PATCH', `/repos/${repo}/git/refs/heads/${encodeURIComponent(branch)}`, { sha: commit.sha });
  return { changed, removed, url: `https://github.com/${repo}/commit/${commit.sha}` };
}

// returns { path: Uint8Array }
export async function pullFromGitHub({ token, repo, branch, onProgress = () => {} }) {
  const h = await head(token, repo, branch);
  if (!h) throw new Error(`GitHub: branch "${branch}" not found or the repository is empty.`);
  const tree = await gh(token, 'GET', `/repos/${repo}/git/trees/${h.tree}?recursive=1`);
  if (tree.truncated) throw new Error('This repository is too large to pull.');
  const out = {};
  const blobs = (tree.tree || []).filter((t) => t.type === 'blob' && t.path !== '.textogether');
  for (let i = 0; i < blobs.length; i++) {
    onProgress(`Downloading ${blobs[i].path} (${i + 1}/${blobs.length})`);
    const b = await gh(token, 'GET', `/repos/${repo}/git/blobs/${blobs[i].sha}`);
    out[blobs[i].path] = unb64(b.content);
  }
  return out;
}
