import { pathToFileURL } from 'node:url';

const stageHost = /^[0-9a-f]{8,32}\.wmt-v2\.pages\.dev$/;
const assetPath = /^\/assets\/[A-Za-z0-9_.-]+\.js$/;
const capabilities = ['files','payments','reader','registration'];

export function enabledStagingCapabilities(disabled = '') {
  const excluded = new Set(disabled.split(',').map(value=>value.trim()).filter(Boolean));
  for (const name of excluded) {
    if (!capabilities.includes(name)) throw new Error('Unknown staging capability');
  }
  return capabilities.filter(name=>!excluded.has(name));
}

export function immutableStagingPreview(raw) {
  let url;
  try { url = new URL(raw); } catch { throw new Error('Expected an immutable WMT staging preview URL'); }
  if (url.protocol!=='https:' || !stageHost.test(url.hostname) || url.username || url.password ||
      url.port || url.pathname!=='/' || url.search || url.hash) {
    throw new Error('Expected an immutable WMT staging preview URL');
  }
  return url.origin;
}

export async function smokePreview(raw, fetcher = fetch) {
  return smokeOrigin(immutableStagingPreview(raw), fetcher);
}

/** F-13: the same read-only checks on an origin the caller has already vetted (release-gate.mjs). */
export async function smokeOrigin(origin, fetcher = fetch) {
  const get = async path => {
    const response = await fetcher(new URL(path,origin),{redirect:'manual',signal:AbortSignal.timeout(8000)});
    if (!response.ok) throw new Error('Preview '+path+' returned HTTP '+response.status);
    return response;
  };
  let modulePath;
  for (const path of ['/','/today']) {
    const response = await get(path);
    if (!/^text\/html\b/i.test(response.headers.get('content-type')??'')) {
      throw new Error('Preview '+path+' did not serve HTML');
    }
    const html = await response.text();
    if (!/<div\b[^>]*\bid=(['"])root\1/i.test(html)) throw new Error('Preview '+path+' omitted the app shell');
    const modules = [...html.matchAll(/<script\b[^>]*>/gi)].map(([tag])=>tag)
      .filter(tag=>/\btype=(['"])module\1/i.test(tag))
      .map(tag=>tag.match(/\bsrc=(['"])([^'"]+)\1/i)?.[2]);
    const candidate = modules.find(path=>assetPath.test(path??''));
    if (!candidate) throw new Error('Preview '+path+' had no same-origin JavaScript asset');
    if (modulePath && candidate!==modulePath) throw new Error('Preview app shell is inconsistent across routes');
    modulePath = candidate;
  }
  const asset = await get(modulePath);
  if (!/^(?:text|application)\/(?:java|ecma)script\b/i.test(asset.headers.get('content-type')??'')) {
    throw new Error('Preview did not serve the expected JavaScript asset');
  }
  await asset.body?.cancel();
}

if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url) {
  try {
    if (process.argv[2]==='--capabilities') {
      console.log(enabledStagingCapabilities(process.argv[3]).join(','));
    } else {
      await smokePreview(process.argv[2]);
      console.log('Staging preview smoke passed: public shell, protected route shell, bundled asset.');
    }
  } catch (error) {
    console.error(error instanceof Error ? error.message : 'Preview verification failed');
    process.exitCode = 1;
  }
}
